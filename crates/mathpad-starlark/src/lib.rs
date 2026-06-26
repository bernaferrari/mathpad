use serde::{Deserialize, Serialize};
use starlark::environment::{Globals, GlobalsBuilder, Module};
use starlark::eval::Evaluator;
use starlark::starlark_module;
use starlark::syntax::{AstModule, Dialect};
use starlark::values::dict::{AllocDict, DictRef};
use starlark::values::float::StarlarkFloat;
use starlark::values::list::{AllocList, ListRef};
use starlark::values::{Heap, Value};
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct EvalOk {
    ok: bool,
    value: serde_json::Value,
    globals: BTreeMap<String, serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Deserialize, Default)]
struct EvalInputGlobals {
    #[serde(default)]
    variables: BTreeMap<String, serde_json::Value>,
}

fn as_f64(v: Value<'_>) -> anyhow::Result<f64> {
    let s = v.to_string();
    s.parse::<f64>()
        .map_err(|_| anyhow::anyhow!("expected number, got {s}"))
}

fn json_to_starlark<'v>(heap: Heap<'v>, v: &serde_json::Value) -> anyhow::Result<Value<'v>> {
    Ok(match v {
        serde_json::Value::Null => Value::new_none(),
        serde_json::Value::Bool(b) => Value::new_bool(*b),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                heap.alloc(i)
            } else if let Some(f) = n.as_f64() {
                if f.fract() == 0.0 && f >= i64::MIN as f64 && f <= i64::MAX as f64 {
                    heap.alloc(f as i64)
                } else {
                    heap.alloc(StarlarkFloat(f))
                }
            } else {
                Value::new_none()
            }
        }
        serde_json::Value::String(s) => heap.alloc(s.as_str()),
        serde_json::Value::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                out.push(json_to_starlark(heap, item)?);
            }
            heap.alloc(AllocList(out))
        }
        serde_json::Value::Object(map) => {
            let mut pairs = Vec::with_capacity(map.len());
            for (k, val) in map {
                pairs.push((heap.alloc(k.as_str()), json_to_starlark(heap, val)?));
            }
            heap.alloc(AllocDict(pairs))
        }
    })
}

fn starlark_to_json(v: Value<'_>) -> serde_json::Value {
    if v.is_none() {
        return serde_json::Value::Null;
    }
    if let Some(b) = v.unpack_bool() {
        return serde_json::Value::Bool(b);
    }
    if let Some(i) = v.unpack_i32() {
        return serde_json::json!(i);
    }
    let s = v.to_string();
    if let Ok(i) = s.parse::<i64>() {
        return serde_json::json!(i);
    }
    if let Ok(f) = s.parse::<f64>() {
        return serde_json::json!(f);
    }
    if let Some(list) = ListRef::from_value(v) {
        let items: Vec<serde_json::Value> = list.iter().map(starlark_to_json).collect();
        return serde_json::Value::Array(items);
    }
    if let Some(dict) = DictRef::from_value(v) {
        let mut map = serde_json::Map::new();
        for (k, val) in dict.iter() {
            map.insert(k.to_string(), starlark_to_json(val));
        }
        return serde_json::Value::Object(map);
    }
    serde_json::Value::String(s)
}

#[starlark_module]
fn math_helpers(builder: &mut GlobalsBuilder) {
    fn sqrt(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.sqrt()))
    }
    fn sin(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.sin()))
    }
    fn cos(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.cos()))
    }
    fn tan(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.tan()))
    }
    fn abs(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.abs()))
    }
    fn floor(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.floor()))
    }
    fn ceil(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.ceil()))
    }
    fn round(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.round()))
    }
    fn pow(x: Value, y: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.powf(as_f64(y)?)))
    }
    fn min(x: Value, y: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.min(as_f64(y)?)))
    }
    fn max(x: Value, y: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.max(as_f64(y)?)))
    }
    fn log(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.ln()))
    }
    fn log10(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.log10()))
    }
    fn exp(x: Value) -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(as_f64(x)?.exp()))
    }
    fn pi() -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(std::f64::consts::PI))
    }
    fn e() -> anyhow::Result<StarlarkFloat> {
        Ok(StarlarkFloat(std::f64::consts::E))
    }
}

fn build_globals() -> Globals {
    GlobalsBuilder::standard().with(math_helpers).build()
}

/// Evaluate Starlark `code` with optional JSON globals.
/// Returns JSON: { ok, value, globals, error? }
#[wasm_bindgen]
pub fn evaluate(code: &str, globals_json: &str) -> String {
    match evaluate_inner(code, globals_json) {
        Ok(v) => serde_json::to_string(&v).unwrap_or_else(|e| {
            serde_json::json!({
                "ok": false,
                "value": null,
                "globals": {},
                "error": e.to_string()
            })
            .to_string()
        }),
        Err(e) => serde_json::json!({
            "ok": false,
            "value": null,
            "globals": {},
            "error": format!("{e:#}")
        })
        .to_string(),
    }
}

fn evaluate_inner(code: &str, globals_json: &str) -> anyhow::Result<EvalOk> {
    let trimmed = code.trim();
    if trimmed.is_empty() {
        anyhow::bail!("Empty");
    }

    let input: EvalInputGlobals = if globals_json.trim().is_empty() {
        EvalInputGlobals::default()
    } else {
        serde_json::from_str(globals_json).unwrap_or_default()
    };

    let dialect = Dialect::Standard;
    let source = if looks_like_statement(trimmed) {
        trimmed.to_string()
    } else {
        format!("RESULT = ({trimmed})")
    };

    let ast = AstModule::parse("mathpad.star", source, &dialect)
        .map_err(|e| anyhow::anyhow!("{e}"))?;

    Module::with_temp_heap(|module| -> anyhow::Result<EvalOk> {
        for (k, v) in &input.variables {
            let sv = json_to_starlark(module.heap(), v)?;
            module.set(k, sv);
        }

        let globals = build_globals();
        let mut eval = Evaluator::new(&module);
        let value = eval
            .eval_module(ast, &globals)
            .map_err(|e| anyhow::anyhow!("{e}"))?;

        let result_value = module.get("RESULT").unwrap_or(value);

        let mut out_globals = BTreeMap::new();
        let names: Vec<String> = module.names().map(|n| n.as_str().to_string()).collect();
        for key in names {
            if key == "RESULT" {
                continue;
            }
            if let Some(v) = module.get(&key) {
                out_globals.insert(key, starlark_to_json(v));
            }
        }

        Ok(EvalOk {
            ok: true,
            value: starlark_to_json(result_value),
            globals: out_globals,
            error: None,
        })
    })
}

fn looks_like_statement(s: &str) -> bool {
    if s.contains('\n') {
        return true;
    }
    let head = s.split_whitespace().next().unwrap_or("");
    if matches!(
        head,
        "def" | "if" | "for" | "load" | "pass" | "return" | "lambda"
    ) {
        return true;
    }
    s.contains('=')
        && !s.contains("==")
        && !s.contains("!=")
        && !s.contains("<=")
        && !s.contains(">=")
}

#[wasm_bindgen(start)]
pub fn start() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eval_expr() {
        let out = evaluate("1 + 2 * 3", r#"{"variables":{}}"#);
        let v: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["value"], 7);
    }

    #[test]
    fn eval_assign() {
        let out = evaluate("x = 10", r#"{"variables":{}}"#);
        let v: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["globals"]["x"], 10);
    }

    #[test]
    fn eval_math_builtin() {
        let out = evaluate("sqrt(16)", r#"{"variables":{}}"#);
        let v: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["value"], 4.0);
    }
}
