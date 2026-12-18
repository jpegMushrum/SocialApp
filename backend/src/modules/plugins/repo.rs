use sqlx::{types::Json, PgPool};
use uuid::Uuid;

use super::models::{Detail, Mark, Plugin, SavePlugin, Source};
use crate::errors::{AppError, AppResult};

fn missing() -> AppError {
    AppError::NotFound("Плагин или версия недоступны".into())
}

const SUMMARY: &str = "
    p.id, p.author_id, u.username, p.revision,
    COALESCE(CASE WHEN p.author_id = $1 THEN p.draft->>'name' END, p.name) AS name,
    COALESCE(CASE WHEN p.author_id = $1 THEN p.draft->>'description' END, p.description) AS description,
    COALESCE(CASE WHEN p.author_id = $1 THEN p.draft->>'cover' END, p.cover) AS cover,
    p.published_at IS NOT NULL AS published, p.deleted_at IS NOT NULL AS deleted,
    p.author_id = $1 AND p.draft IS NOT NULL AS has_draft,
    l.version_id, v.version, v.kind, COALESCE(l.is_favorite, false) AS is_favorite, l.last_used_at";

const JOINS: &str = "
    FROM plugins p JOIN users u ON u.id = p.author_id
    LEFT JOIN plugin_library l ON l.plugin_id = p.id AND l.user_id = $1
    LEFT JOIN plugin_versions v ON v.id = l.version_id";

// The list never transfers source code, including drafts.
pub async fn list(db: &PgPool, user: Uuid) -> AppResult<Vec<Plugin>> {
    Ok(sqlx::query_as(&format!(
        "SELECT {SUMMARY} {JOINS}
        WHERE (p.author_id = $1 AND p.deleted_at IS NULL) OR l.user_id IS NOT NULL
        ORDER BY COALESCE(l.added_at, p.created_at) DESC"
    ))
    .bind(user)
    .fetch_all(db)
    .await?)
}

// Withdrawing a release leaves existing readers access only to their pinned version.
pub async fn detail(db: &PgPool, user: Uuid, id: Uuid) -> AppResult<Detail> {
    sqlx::query_as(&format!("SELECT {SUMMARY},
        CASE WHEN p.author_id = $1 THEN p.draft->'source' END AS draft,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'version', r.version, 'stable', r.stable, 'created_at', r.created_at
        ) ORDER BY r.version DESC)
        FROM plugin_versions r WHERE r.plugin_id = p.id
            AND (p.author_id = $1 OR p.published_at IS NOT NULL OR l.version_id = r.id)), '[]') AS versions
        {JOINS} WHERE p.id = $2 AND (l.user_id IS NOT NULL OR p.published_at IS NOT NULL
            OR (p.author_id = $1 AND p.deleted_at IS NULL))"))
        .bind(user).bind(id).fetch_optional(db).await?.ok_or_else(missing)
}

pub async fn source(db: &PgPool, user: Uuid, id: Uuid, version: Uuid) -> AppResult<Source> {
    sqlx::query_as(
        "SELECT v.kind, v.html, v.css, v.js, v.uniforms, v.resources
        FROM plugin_versions v JOIN plugins p ON p.id = v.plugin_id
        WHERE p.id = $2 AND v.id = $3 AND (
            (p.author_id = $1 AND p.deleted_at IS NULL) OR p.published_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM plugin_library WHERE user_id = $1 AND version_id = v.id))",
    )
    .bind(user)
    .bind(id)
    .bind(version)
    .fetch_optional(db)
    .await?
    .ok_or_else(missing)
}

pub async fn save(db: &PgPool, user: Uuid, id: Option<Uuid>, req: SavePlugin) -> AppResult<Uuid> {
    req.validate()?;
    let mut tx = db.begin().await?;
    // Keep unreleased metadata out of other users' libraries too.
    let draft = (!req.release).then(|| serde_json::json!({
        "name": req.name.trim(), "description": req.description, "cover": req.cover, "source": req.source
    }));
    let id = if let Some(id) = id {
        let revision: i32 = sqlx::query_scalar(
            "SELECT revision FROM plugins
            WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL FOR UPDATE",
        )
        .bind(id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(missing)?;
        if Some(revision) != req.revision {
            return Err(AppError::Conflict(
                "Плагин изменён на другом устройстве. Откройте его заново.".into(),
            ));
        }
        sqlx::query(
            "UPDATE plugins SET
            name = CASE WHEN $5::jsonb IS NULL THEN $2 ELSE name END,
            description = CASE WHEN $5 IS NULL THEN $3 ELSE description END,
            cover = CASE WHEN $5 IS NULL THEN $4 ELSE cover END,
            draft = $5,
            revision = revision + 1, updated_at = now() WHERE id = $1",
        )
        .bind(id)
        .bind(req.name.trim())
        .bind(&req.description)
        .bind(&req.cover)
        .bind(draft)
        .execute(&mut *tx)
        .await?;
        id
    } else {
        let created = sqlx::query_scalar("INSERT INTO plugins (author_id, name, description, cover, draft, import_id)
            VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (author_id, import_id) DO NOTHING RETURNING id")
            .bind(user).bind(req.name.trim()).bind(&req.description).bind(&req.cover).bind(draft)
            .bind(req.import_id).fetch_optional(&mut *tx).await?;
        match created {
            Some(id) => id,
            None => {
                // A browser may retry after the first response was lost.
                return sqlx::query_scalar("SELECT p.id FROM plugins p JOIN plugin_versions v ON p.id = v.plugin_id
                    WHERE p.author_id = $1 AND p.import_id = $2 AND p.deleted_at IS NULL AND v.version = 1
                    AND (v.kind, v.html, v.css, v.js) = ($3, $4, $5, $6)")
                    .bind(user).bind(req.import_id).bind(&req.source.kind).bind(&req.source.html)
                    .bind(&req.source.css).bind(&req.source.js).fetch_optional(&mut *tx).await?
                    .ok_or_else(|| AppError::Conflict("Этот шаблон уже переносился и был изменён или удалён".into()));
            }
        }
    };

    if req.release {
        // The parent row is locked until commit. Two devices cannot issue the same number.
        let s = &req.source;
        let (version_id, number): (Uuid, i32) = sqlx::query_as(
            "INSERT INTO plugin_versions
            (plugin_id, version, stable, kind, html, css, js, uniforms, resources)
            SELECT $1, COALESCE(MAX(version), 0) + 1, $2, $3, $4, $5, $6, $7, $8
            FROM plugin_versions WHERE plugin_id = $1 RETURNING id, version",
        )
        .bind(id)
        .bind(req.stable)
        .bind(&s.kind)
        .bind(&s.html)
        .bind(&s.css)
        .bind(&s.js)
        .bind(Json(&s.uniforms))
        .bind(&s.resources)
        .fetch_one(&mut *tx)
        .await?;
        // Never move a pin on release, even for the author.
        if number == 1 {
            sqlx::query(
                "INSERT INTO plugin_library (user_id, plugin_id, version_id) VALUES ($1, $2, $3)",
            )
            .bind(user)
            .bind(id)
            .bind(version_id)
            .execute(&mut *tx)
            .await?;
        }
    }
    tx.commit().await?;
    Ok(id)
}

pub async fn set_stable(
    db: &PgPool,
    user: Uuid,
    id: Uuid,
    version: Uuid,
    stable: bool,
) -> AppResult<()> {
    let result = sqlx::query(
        "UPDATE plugin_versions v SET stable = $4 FROM plugins p
        WHERE p.id = $2 AND p.author_id = $1 AND p.deleted_at IS NULL
            AND v.plugin_id = p.id AND v.id = $3",
    )
    .bind(user)
    .bind(id)
    .bind(version)
    .bind(stable)
    .execute(db)
    .await?;
    changed(result)
}

pub async fn publish(db: &PgPool, user: Uuid, id: Uuid, published: bool) -> AppResult<()> {
    let result = sqlx::query(
        "UPDATE plugins SET published_at = CASE WHEN $3 THEN now() END
        WHERE id = $2 AND author_id = $1 AND deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM plugin_versions WHERE plugin_id = $2)",
    )
    .bind(user)
    .bind(id)
    .bind(published)
    .execute(db)
    .await?;
    changed(result)
}

pub async fn delete(db: &PgPool, user: Uuid, id: Uuid) -> AppResult<()> {
    let mut tx = db.begin().await?;
    changed(
        sqlx::query(
            "UPDATE plugins SET deleted_at = now(), published_at = NULL, draft = NULL
        WHERE id = $2 AND author_id = $1 AND deleted_at IS NULL",
        )
        .bind(user)
        .bind(id)
        .execute(&mut *tx)
        .await?,
    )?;
    sqlx::query("DELETE FROM plugin_library WHERE user_id = $1 AND plugin_id = $2")
        .bind(user)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn select(db: &PgPool, user: Uuid, id: Uuid, version: Uuid) -> AppResult<()> {
    let result = sqlx::query(
        "INSERT INTO plugin_library (user_id, plugin_id, version_id)
        SELECT $1, p.id, v.id FROM plugins p JOIN plugin_versions v ON p.id = v.plugin_id
        WHERE p.id = $2 AND v.id = $3 AND p.deleted_at IS NULL
            AND (p.published_at IS NOT NULL OR p.author_id = $1) FOR SHARE OF p
        ON CONFLICT (user_id, plugin_id) DO UPDATE SET version_id = EXCLUDED.version_id",
    )
    .bind(user)
    .bind(id)
    .bind(version)
    .execute(db)
    .await?;
    changed(result)
}

pub async fn mark(db: &PgPool, user: Uuid, id: Uuid, mark: Mark) -> AppResult<()> {
    let query = match mark {
        Mark::Favorite(value) => sqlx::query(
            "UPDATE plugin_library SET is_favorite = $1
            WHERE user_id = $2 AND plugin_id = $3",
        )
        .bind(value),
        Mark::Used(version) => sqlx::query(
            "UPDATE plugin_library SET last_used_at = now()
            WHERE version_id = $1 AND user_id = $2 AND plugin_id = $3",
        )
        .bind(version),
    };
    changed(query.bind(user).bind(id).execute(db).await?)
}

pub async fn remove(db: &PgPool, user: Uuid, id: Uuid) -> AppResult<()> {
    changed(
        sqlx::query("DELETE FROM plugin_library WHERE user_id = $1 AND plugin_id = $2")
            .bind(user)
            .bind(id)
            .execute(db)
            .await?,
    )
}

fn changed(result: sqlx::postgres::PgQueryResult) -> AppResult<()> {
    if result.rows_affected() == 0 {
        Err(missing())
    } else {
        Ok(())
    }
}
