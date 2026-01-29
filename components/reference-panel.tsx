import { ScrollArea } from "@/components/ui/scroll-area"
import { Hash, FenceIcon as Function, Sigma, Calendar, Ruler, Braces } from "lucide-react"

const REFERENCE_SECTIONS = [
  {
    title: "Constants",
    icon: Hash,
    items: [
      { name: "pi", description: "3.14159... (π)" },
      { name: "e", description: "2.71828... (Euler's)" },
      { name: "tau", description: "6.28318... (2π)" },
      { name: "phi", description: "1.61803... (Golden ratio)" },
      { name: "sqrt2", description: "1.41421..." },
      { name: "c", description: "Speed of light (m/s)" },
      { name: "G", description: "Gravitational constant" },
      { name: "Na", description: "Avogadro's number" },
    ],
  },
  {
    title: "Math Functions",
    icon: Function,
    items: [
      { name: "sqrt(x), abs(x)", description: "Square root, absolute" },
      { name: "sin, cos, tan", description: "Trig (radians)" },
      { name: "log(x, [base])", description: "Logarithm (default base 10)" },
      { name: "ln(x), exp(x)", description: "Natural log, e^x" },
      { name: "mod(a, b)", description: "Modulo" },
      { name: "i", description: "Imaginary unit (0 + 1i)" },
      { name: "complex(re, im)", description: "Create complex number" },
      { name: "re(z), im(z)", description: "Real / Imaginary part" },
      { name: "conj(z), mag(z)", description: "Conjugate / Magnitude" },
    ],
  },
  {
    title: "Advanced & Calculus",
    icon: Function,
    items: [
      { name: "deriv(f, x)", description: "Derivative of f at x" },
      { name: "integrate(f, a, b)", description: "Integral of f from a to b" },
    ],
  },
  {
    title: "Data & Tensors",
    icon: Sigma,
    items: [
      { name: "a .. b", description: "Range generation" },
      { name: "list.prop", description: "Implicit column pluck" },
      { name: "indexBy(list, key)", description: "Create lookup map" },
      { name: "lookup(k, keys, vals)", description: "Excel VLOOKUP style" },
      { name: "unique(list)", description: "Distinct values" },
      { name: "zip(a, b), stack(a, b)", description: "Merge/Combine arrays" },
      { name: "take(list, n)", description: "First N items" },
      { name: "dot(v1, v2)", description: "Dot product" },
    ],
  },
  {
    title: "Data Pipelines",
    icon: Sigma,
    items: [
      { name: "data | plot(x, y)", description: "Plot chart" },
      { name: "map(list, expr)", description: "Transform list" },
      { name: "filter(list, expr)", description: "Filter list" },
      { name: "sort(list, key)", description: "Sort by key" },
    ],
  },
  {
    title: "String Methods",
    icon: Braces,
    items: [
      { name: "str.upper()", description: "UPPERCASE" },
      { name: "str.lower()", description: "lowercase" },
      { name: "str.trim()", description: "Remove spaces" },
      { name: "str.len()", description: "Length" },
      { name: "str.slice(start, end)", description: "Substring" },
    ],
  },
  {
    title: "Formatting",
    icon: Hash,
    items: [
      { name: "1_000_000", description: "Numeric separators" },
      { name: "100$", description: "Currency unit" },
      { name: "10km", description: "Physical unit" },
    ],
  },
  {
    title: "String Methods",
    icon: Braces,
    items: [
      { name: "str.upper()", description: "UPPERCASE" },
      { name: "str.lower()", description: "lowercase" },
      { name: "str.trim()", description: "Remove spaces" },
      { name: "str.len()", description: "Length" },
      { name: "str.slice(start, end)", description: "Substring" },
    ],
  },
  {
    title: "Formatting",
    icon: Hash,
    items: [
      { name: "1_000_000", description: "Numeric separators" },
      { name: "100$", description: "Currency unit" },
      { name: "10km", description: "Physical unit" },
    ],
  },
  {
    title: "User Functions",
    icon: Function,
    items: [
      { name: "f(x) = x^2 + 1", description: "Single-line function" },
      { name: "f(x) = ... end", description: "Multiline body, finish with end" },
    ],
  },
]

export function ReferencePanel() {
  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-6">
        {REFERENCE_SECTIONS.map((section) => {
          const Icon = section.icon
          return (
            <div key={section.title} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                <Icon className="h-3 w-3" />
                <span>{section.title}</span>
              </div>
              <div className="space-y-1">
                {section.items.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-start justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-muted/50 transition-colors"
                  >
                    <code className="text-xs font-mono text-primary font-medium">{item.name}</code>
                    <span className="text-[10px] text-muted-foreground text-right">{item.description}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </ScrollArea>
  )
}
