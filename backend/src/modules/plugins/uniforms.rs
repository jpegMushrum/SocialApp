use super::models::Source;
use crate::errors::{AppError, AppResult};
use regex::Regex;
use serde_json::Value;
use std::{collections::HashSet, sync::LazyLock};

static TOKEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{\{([a-zA-Z0-9_]+)\}\}").unwrap());

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && !matches!(name, "id" | "selection")
        && !name.as_bytes()[0].is_ascii_digit()
        && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

fn valid_number(field: &Value, integer: bool) -> bool {
    let number = |key: &str| {
        field[key].as_f64().filter(|x| {
            x.is_finite() && (!integer || (x.fract() == 0.0 && x.abs() <= 9_007_199_254_740_991.0))
        })
    };
    let Some(value) = number("initial") else {
        return false;
    };
    let has_limits = ["min", "max", "step"]
        .iter()
        .any(|key| field.get(key).is_some());
    // Versions created before the editor used min/max/step without a control name.
    match field.get("control") {
        None if !has_limits => return true,
        Some(c) if c == "number" => return !has_limits,
        Some(c) if c != "range" => return false,
        _ => {}
    }
    let (Some(min), Some(max), Some(step)) = (number("min"), number("max"), number("step")) else {
        return false;
    };
    let steps = (value - min) / step;
    min < max && step > 0.0 && (min..=max).contains(&value) && (steps - steps.round()).abs() < 1e-8
}

fn valid_enum(field: &Value) -> bool {
    let (Some(options), Some(initial)) = (field["options"].as_array(), field["initial"].as_str())
    else {
        return false;
    };
    let mut values = HashSet::new();
    for option in options {
        let value = match option.as_str() {
            Some(legacy) => legacy,
            None => {
                if option["label"].as_str().is_none_or(|s| s.trim().is_empty()) {
                    return false;
                }
                let Some(value) = option["value"].as_str() else {
                    return false;
                };
                value
            }
        };
        if value.trim().is_empty() || !values.insert(value) {
            return false;
        }
    }
    values.contains(initial)
}

fn valid_field(field: &Value) -> bool {
    if field["label"].as_str().is_none_or(|s| s.trim().is_empty()) {
        return false;
    }
    let initial = &field["initial"];
    match field["type"].as_str() {
        Some("String") => initial
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= 2000),
        Some("Boolean") => initial.is_boolean(),
        Some("Color") => initial.as_str().is_some_and(|s| {
            s.len() == 7
                && s.starts_with('#')
                && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        }),
        Some("Integer") => valid_number(field, true),
        Some("Float") => valid_number(field, false),
        Some("Enum") => valid_enum(field),
        _ => false,
    }
}

pub(super) fn validate(source: &Source, release: bool) -> AppResult<()> {
    if source.uniforms.len() > 64 {
        return Err(AppError::Validation(
            "Допустимо не более 64 параметров".into(),
        ));
    }
    let mut names = HashSet::new();
    for (i, field) in source.uniforms.iter().enumerate() {
        let name = field["name"].as_str().unwrap_or_default();
        if !valid_name(name) || !names.insert(name) || !valid_field(field) {
            return Err(AppError::Validation(format!(
                "Проверьте параметр №{}",
                i + 1
            )));
        }
    }
    if release {
        // Old clients omitted the schema for the original six fields.
        if source.uniforms.is_empty() {
            names.extend(["text", "color", "speed", "height", "align", "stars"]);
        }
        names.insert("id");
        for (html, code) in [
            (true, &source.html),
            (false, &source.css),
            (false, &source.js),
        ] {
            for token in TOKEN.captures_iter(code) {
                if !names.contains(&token[1]) && !(html && &token[1] == "selection") {
                    return Err(AppError::Validation(format!(
                        "Проверьте параметр {}",
                        &token[0]
                    )));
                }
            }
        }
    }
    Ok(())
}
