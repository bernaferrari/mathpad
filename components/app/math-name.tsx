"use client"

import { useMemo } from "react"
import { prettyName } from "@/lib/notebook/greek"
import { typesetLine } from "@/lib/notebook/mathml"

/**
 * A value or function name drawn the way the notebook draws it (v0 → v₀,
 * theta → θ, f(x)), so lists beside the page read in the same notation.
 */
export function MathName({ name, params, className }: { name: string; params?: string[]; className?: string }) {
  const mathml = useMemo(() => {
    try {
      const source = params ? `${name}(${params.join(", ")})` : name
      return typesetLine(source, {
        decimal: ".",
        styleSymbols: true,
        variables: new Set(params ? params : [name]),
        functions: params ? new Set([name]) : undefined,
      })?.mathml
    } catch {
      return undefined
    }
  }, [name, params])
  if (!mathml) return <span className={className}>{params ? `${name}(${params.join(", ")})` : prettyName(name)}</span>
  // Symbols carry their own hue chips, exactly as on the page.
  return (
    <span
      className={`np-typeset np-math-name ${className ?? ""}`}
      dangerouslySetInnerHTML={{ __html: `<math>${mathml}</math>` }}
    />
  )
}
