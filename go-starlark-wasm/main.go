// Minimal Starlark evaluator for size benchmarking (browser + WASI).
package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strings"
	"sync"

	"go.starlark.net/starlark"
)

type evalResponse struct {
	OK      bool                   `json:"ok"`
	Value   interface{}            `json:"value"`
	Globals map[string]interface{} `json:"globals"`
	Error   string                 `json:"error,omitempty"`
}

var (
	mu      sync.Mutex
	thread  = &starlark.Thread{Name: "mathpad"}
	predecl starlark.StringDict
)

func init() {
	predecl = starlark.StringDict{
		"sqrt": starlark.NewBuiltin("sqrt", unaryFloat("sqrt", math.Sqrt)),
		"sin":  starlark.NewBuiltin("sin", unaryFloat("sin", math.Sin)),
		"cos":  starlark.NewBuiltin("cos", unaryFloat("cos", math.Cos)),
		"abs":  starlark.NewBuiltin("abs", unaryFloat("abs", math.Abs)),
		"pi":   starlark.Float(math.Pi),
		"e":    starlark.Float(math.E),
	}
}

func unaryFloat(name string, fn func(float64) float64) func(*starlark.Thread, *starlark.Builtin, starlark.Tuple, []starlark.Tuple) (starlark.Value, error) {
	return func(_ *starlark.Thread, _ *starlark.Builtin, args starlark.Tuple, _ []starlark.Tuple) (starlark.Value, error) {
		if len(args) != 1 {
			return nil, fmt.Errorf("%s: got %d arguments, want 1", name, len(args))
		}
		f, ok := starlark.AsFloat(args[0])
		if !ok {
			return nil, fmt.Errorf("%s: got %s, want float", name, args[0].Type())
		}
		return starlark.Float(fn(f)), nil
	}
}

func looksLikeStatement(s string) bool {
	if strings.Contains(s, "\n") {
		return true
	}
	head := strings.Fields(s)
	if len(head) == 0 {
		return false
	}
	switch head[0] {
	case "def", "if", "for", "load", "pass", "return", "lambda":
		return true
	}
	return strings.Contains(s, "=") &&
		!strings.Contains(s, "==") &&
		!strings.Contains(s, "!=") &&
		!strings.Contains(s, "<=") &&
		!strings.Contains(s, ">=")
}

func toStarlark(v interface{}) (starlark.Value, error) {
	switch t := v.(type) {
	case nil:
		return starlark.None, nil
	case bool:
		return starlark.Bool(t), nil
	case float64:
		if t == float64(int64(t)) {
			return starlark.MakeInt64(int64(t)), nil
		}
		return starlark.Float(t), nil
	case json.Number:
		if i, err := t.Int64(); err == nil {
			return starlark.MakeInt64(i), nil
		}
		f, _ := t.Float64()
		return starlark.Float(f), nil
	case string:
		return starlark.String(t), nil
	case []interface{}:
		elems := make([]starlark.Value, len(t))
		for i, item := range t {
			sv, err := toStarlark(item)
			if err != nil {
				return nil, err
			}
			elems[i] = sv
		}
		return starlark.NewList(elems), nil
	case map[string]interface{}:
		d := starlark.NewDict(len(t))
		for k, item := range t {
			sv, err := toStarlark(item)
			if err != nil {
				return nil, err
			}
			if err := d.SetKey(starlark.String(k), sv); err != nil {
				return nil, err
			}
		}
		return d, nil
	default:
		return starlark.String(fmt.Sprint(t)), nil
	}
}

func fromStarlark(v starlark.Value) interface{} {
	switch t := v.(type) {
	case starlark.NoneType:
		return nil
	case starlark.Bool:
		return bool(t)
	case starlark.Int:
		if i, ok := t.Int64(); ok {
			return i
		}
		return t.String()
	case starlark.Float:
		return float64(t)
	case starlark.String:
		return string(t)
	case *starlark.List:
		out := make([]interface{}, t.Len())
		for i := 0; i < t.Len(); i++ {
			out[i] = fromStarlark(t.Index(i))
		}
		return out
	case *starlark.Dict:
		out := map[string]interface{}{}
		for _, item := range t.Items() {
			out[fmt.Sprint(fromStarlark(item[0]))] = fromStarlark(item[1])
		}
		return out
	default:
		return v.String()
	}
}

// EvaluateJSON runs Starlark code with optional globals JSON.
func EvaluateJSON(code string, variablesJSON string) string {
	mu.Lock()
	defer mu.Unlock()

	vars := map[string]interface{}{}
	if strings.TrimSpace(variablesJSON) != "" {
		dec := json.NewDecoder(strings.NewReader(variablesJSON))
		dec.UseNumber()
		_ = dec.Decode(&vars)
		if inner, ok := vars["variables"].(map[string]interface{}); ok {
			vars = inner
		}
	}

	globals := make(starlark.StringDict, len(predecl)+len(vars))
	for k, v := range predecl {
		globals[k] = v
	}
	for k, v := range vars {
		sv, err := toStarlark(v)
		if err != nil {
			return mustJSON(evalResponse{OK: false, Error: err.Error(), Globals: map[string]interface{}{}})
		}
		globals[k] = sv
	}

	src := strings.TrimSpace(code)
	if src == "" {
		return mustJSON(evalResponse{OK: false, Error: "Empty", Globals: map[string]interface{}{}})
	}
	if !looksLikeStatement(src) {
		src = "RESULT = (" + src + ")"
	}

	result, err := starlark.ExecFile(thread, "mathpad.star", src, globals)
	if err != nil {
		return mustJSON(evalResponse{OK: false, Error: err.Error(), Globals: map[string]interface{}{}})
	}

	outGlobals := map[string]interface{}{}
	var value interface{}
	for k, v := range result {
		if k == "RESULT" {
			value = fromStarlark(v)
			continue
		}
		if _, isPre := predecl[k]; isPre {
			continue
		}
		if strings.HasPrefix(k, "_") {
			continue
		}
		outGlobals[k] = fromStarlark(v)
	}

	return mustJSON(evalResponse{OK: true, Value: value, Globals: outGlobals})
}

func mustJSON(v evalResponse) string {
	b, err := json.Marshal(v)
	if err != nil {
		return `{"ok":false,"value":null,"globals":{},"error":"marshal failed"}`
	}
	return string(b)
}

func main() {
	if len(os.Args) >= 2 {
		vars := "{}"
		if len(os.Args) >= 3 {
			vars = os.Args[2]
		}
		fmt.Println(EvaluateJSON(os.Args[1], vars))
		return
	}
	registerBrowser()
}
