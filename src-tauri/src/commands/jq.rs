use std::time::Instant;

use jaq_core::{
    data,
    load::{Arena, File, Loader},
    unwrap_valr, Compiler, Ctx, Vars,
};
use jaq_json::{write::Pp, Num, Rc, Val};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::json::parse_to_value;

const DEFAULT_INDENT: usize = 2;
const DEFAULT_MAX_OUTPUT_BYTES: usize = 5 * 1024 * 1024;
const DEFAULT_MAX_OUTPUTS: usize = 10_000;
const MAX_INDENT: usize = 8;
const MAX_OUTPUT_BYTES: usize = 20 * 1024 * 1024;
const MAX_OUTPUTS: usize = 100_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JqOptions {
    #[serde(default = "default_indent")]
    pub indent: usize,
    #[serde(default)]
    pub raw_output: bool,
    #[serde(default = "default_max_output_bytes")]
    pub max_output_bytes: usize,
    #[serde(default = "default_max_outputs")]
    pub max_outputs: usize,
}

impl Default for JqOptions {
    fn default() -> Self {
        Self {
            indent: DEFAULT_INDENT,
            raw_output: false,
            max_output_bytes: DEFAULT_MAX_OUTPUT_BYTES,
            max_outputs: DEFAULT_MAX_OUTPUTS,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JqResult {
    pub output: String,
    pub output_count: usize,
    pub truncated: bool,
    pub precision_warning: bool,
    pub elapsed_ms: u64,
}

#[tauri::command]
pub async fn jq_query(
    content: String,
    filter: String,
    options: Option<JqOptions>,
) -> Result<JqResult, String> {
    let options = options.unwrap_or_default();
    tokio::task::spawn_blocking(move || run_jq(&content, &filter, options))
        .await
        .map_err(|error| format!("jq task failed: {error}"))?
}

fn default_indent() -> usize {
    DEFAULT_INDENT
}

fn default_max_output_bytes() -> usize {
    DEFAULT_MAX_OUTPUT_BYTES
}

fn default_max_outputs() -> usize {
    DEFAULT_MAX_OUTPUTS
}

fn run_jq(content: &str, filter: &str, options: JqOptions) -> Result<JqResult, String> {
    let started = Instant::now();
    let value = parse_to_value(content)?;
    let precision_warning = contains_unsafe_integer(&value);
    let input = to_jaq_value(value);
    let (output, output_count, truncated) = execute_filter(input, filter, &options)?;

    Ok(JqResult {
        output,
        output_count,
        truncated,
        precision_warning,
        elapsed_ms: started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
    })
}

fn execute_filter(
    input: Val,
    filter_source: &str,
    options: &JqOptions,
) -> Result<(String, usize, bool), String> {
    let defs = jaq_core::defs()
        .chain(jaq_std::defs())
        .chain(jaq_json::defs());
    let funs = jaq_core::funs()
        .chain(jaq_std::funs())
        .chain(jaq_json::funs());

    let program = File {
        code: filter_source,
        path: (),
    };
    let loader = Loader::new(defs);
    let arena = Arena::default();
    let modules = loader
        .load(&arena, program)
        .map_err(|errors| format_load_errors(&errors))?;
    let filter = Compiler::default()
        .with_funs(funs)
        .compile(modules)
        .map_err(|errors| format_compile_errors(&errors))?;

    let ctx = Ctx::<data::JustLut<Val>>::new(&filter.lut, Vars::new([]));
    let iter = filter.id.run((ctx, input)).map(unwrap_valr);

    let max_outputs = options.max_outputs.clamp(1, MAX_OUTPUTS);
    let max_output_bytes = options
        .max_output_bytes
        .clamp(1024, MAX_OUTPUT_BYTES);
    let indent = options.indent.min(MAX_INDENT);

    let mut values = Vec::new();
    let mut truncated = false;
    for result in iter {
        if values.len() >= max_outputs {
            truncated = true;
            break;
        }
        values.push(result.map_err(|error| error.to_string())?);
    }

    let output_count = values.len();
    let mut output = if options.raw_output {
        render_raw_output(&values)
    } else {
        render_json_output(values, indent)
    };

    if output.len() > max_output_bytes {
        truncate_utf8(&mut output, max_output_bytes);
        truncated = true;
    }

    Ok((output, output_count, truncated))
}

fn render_json_output(values: Vec<Val>, indent: usize) -> String {
    if values.is_empty() {
        return String::new();
    }

    let value = if values.len() == 1 {
        values.into_iter().next().expect("single output")
    } else {
        Val::Arr(Rc::new(values))
    };

    let pp = Pp {
        indent: (indent > 0).then(|| " ".repeat(indent)),
        sep_space: indent > 0,
        ..Pp::default()
    };
    let mut buffer = Vec::new();
    if jaq_json::write::write(&mut buffer, &pp, 0, &value).is_err() {
        return String::new();
    }
    String::from_utf8_lossy(&buffer).into_owned()
}

fn render_raw_output(values: &[Val]) -> String {
    values
        .iter()
        .map(render_raw_value)
        .collect::<Vec<_>>()
        .join("\n")
}

fn render_raw_value(value: &Val) -> String {
    match value {
        Val::TStr(bytes) | Val::BStr(bytes) => String::from_utf8_lossy(bytes.as_ref()).into_owned(),
        _ => {
            let mut buffer = Vec::new();
            if jaq_json::write::write(&mut buffer, &Pp::default(), 0, value).is_err() {
                String::new()
            } else {
                String::from_utf8_lossy(&buffer).into_owned()
            }
        }
    }
}

fn truncate_utf8(text: &mut String, max_bytes: usize) {
    if text.len() <= max_bytes {
        return;
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
}

fn format_load_errors<S: std::fmt::Debug>(
    errors: &[(File<S, ()>, jaq_core::load::Error<S>)],
) -> String {
    errors
        .iter()
        .map(|(_, error)| format!("{error:?}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn format_compile_errors<S>(errors: &[(File<S, ()>, Vec<(S, jaq_core::compile::Undefined)>)]) -> String
where
    S: AsRef<str>,
{
    errors
        .iter()
        .flat_map(|(_, inner)| {
            inner
                .iter()
                .map(|(symbol, undefined)| {
                    format!("undefined {}: {}", undefined.as_str(), symbol.as_ref())
                })
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn contains_unsafe_integer(value: &Value) -> bool {
    match value {
        Value::Number(number) => number_is_unsafe_integer(number),
        Value::Array(values) => values.iter().any(contains_unsafe_integer),
        Value::Object(values) => values.values().any(contains_unsafe_integer),
        _ => false,
    }
}

fn number_is_unsafe_integer(number: &serde_json::Number) -> bool {
    let text = number.to_string();
    if text.contains(['.', 'e', 'E']) {
        return false;
    }

    let digits = text.trim_start_matches('-');
    let digits = digits.trim_start_matches('+').trim_start_matches('0');
    if digits.len() < 16 {
        return false;
    }
    digits.len() > 16 || digits > "9007199254740991"
}

fn to_jaq_value(value: Value) -> Val {
    match value {
        Value::Null => Val::Null,
        Value::Bool(value) => Val::Bool(value),
        Value::Number(number) => Val::Num(number_to_jaq_num(&number)),
        Value::String(value) => Val::utf8_str(value.into_bytes()),
        Value::Array(values) => {
            Val::Arr(Rc::new(values.into_iter().map(to_jaq_value).collect()))
        }
        Value::Object(values) => Val::obj(
            values
                .into_iter()
                .map(|(key, value)| {
                    (
                        Val::utf8_str(key.into_bytes()),
                        to_jaq_value(value),
                    )
                })
                .collect(),
        ),
    }
}

fn number_to_jaq_num(number: &serde_json::Number) -> Num {
    let text = number.to_string();
    if text.contains(['.', 'e', 'E']) {
        Num::from_dec_str(&text)
    } else {
        Num::from_str_radix(&text, 10).unwrap_or_else(|| Num::from_dec_str(&text))
    }
}

#[cfg(test)]
mod tests {
    use super::{execute_filter, to_jaq_value, JqOptions};
    use crate::commands::json::parse_to_value;

    fn run(content: &str, filter: &str) -> (String, usize, bool) {
        let input = to_jaq_value(parse_to_value(content).unwrap());
        execute_filter(input, filter, &JqOptions::default()).unwrap()
    }

    #[test]
    fn identity_filter_preserves_key_order() {
        let (output, count, truncated) = run(r#"{"z":1,"a":2}"#, ".");
        assert_eq!(output, "{\n  \"z\": 1,\n  \"a\": 2\n}");
        assert_eq!(count, 1);
        assert!(!truncated);
    }

    #[test]
    fn supports_json5_input() {
        let (output, count, _) = run("{a: 1, b: [2, 3,],}", ".b | length");
        assert_eq!(output, "2");
        assert_eq!(count, 1);
    }

    #[test]
    fn merges_multiple_outputs_into_array() {
        let (output, count, _) = run(r#"{"items":[1,2,3]}"#, ".items[]");
        assert_eq!(output, "[\n  1,\n  2,\n  3\n]");
        assert_eq!(count, 3);
    }

    #[test]
    fn supports_common_summary_filters() {
        let input = r#"{"people":[{"name":"Alice","age":20},{"name":"Bob","age":30}]}"#;
        assert_eq!(run(input, ".people | length").0, "2");
        assert_eq!(
            run(input, r#"[.people[].name] | join(",")"#).0,
            "\"Alice,Bob\""
        );
    }

    #[test]
    fn preserves_large_integers() {
        let (output, _, _) = run(r#"{"id":9007199254740993}"#, ".id");
        assert_eq!(output, "9007199254740993");
    }

    #[test]
    fn raw_output_unquotes_strings() {
        let input = to_jaq_value(parse_to_value(r#"{"name":"Alice"}"#).unwrap());
        let options = JqOptions {
            raw_output: true,
            ..JqOptions::default()
        };
        let (output, count, _) = execute_filter(input, ".name", &options).unwrap();
        assert_eq!(output, "Alice");
        assert_eq!(count, 1);
    }

    #[test]
    fn rejects_invalid_filter() {
        let input = to_jaq_value(parse_to_value("{}").unwrap());
        assert!(execute_filter(input, ".foo |", &JqOptions::default()).is_err());
    }
}
