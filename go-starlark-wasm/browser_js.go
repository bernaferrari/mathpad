//go:build js && wasm

package main

import "syscall/js"

func registerBrowser() {
	js.Global().Set("mathpadStarlarkEvaluate", js.FuncOf(func(this js.Value, args []js.Value) any {
		code := ""
		vars := "{}"
		if len(args) > 0 {
			code = args[0].String()
		}
		if len(args) > 1 {
			vars = args[1].String()
		}
		return EvaluateJSON(code, vars)
	}))
	// Block forever so the Go runtime stays alive for callbacks.
	select {}
}
