export default function IssueText({ issue, language }) {
  return (
    <>
      {language && (
        <strong>
          {language}
          {issue.line && " — строка " + issue.line}
          {issue.column && ", столбец " + issue.column}.{" "}
        </strong>
      )}
      {issue.message}
    </>
  );
}
