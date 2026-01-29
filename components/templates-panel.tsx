"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { Calculator, Percent, Ruler, BarChart3, Calendar, Atom, Pi, TrendingUp, Building2 } from "lucide-react"

interface TemplatesPanelProps {
  onInsert: (template: string) => void
}

const TEMPLATES = [
  {
    id: "basics",
    name: "Basic Math",
    icon: Calculator,
    description: "Arithmetic and algebra",
    template: `<p><strong>Basic Math</strong></p>
<p></p>
<p>// Arithmetic</p>
<p>25 + 17 =></p>
<p>100 - 37 =></p>
<p>12 * 8 =></p>
<p>144 / 12 =></p>
<p></p>
<p>// Powers and roots</p>
<p>5^3 =></p>
<p>sqrt(256) =></p>
<p>cbrt(27) =></p>
<p></p>
<p>// Order of operations</p>
<p>2 + 3 * 4 =></p>
<p>(2 + 3) * 4 =></p>`,
  },
  {
    id: "percentages",
    name: "Percentages",
    icon: Percent,
    description: "Tips, discounts, growth",
    template: `<p><strong>Percentage Calculations</strong></p>
<p></p>
<p>// Calculate percentages</p>
<p>20% of 150 =></p>
<p>15% of 89.99 =></p>
<p></p>
<p>// Tip calculator</p>
<p>bill = 67.50</p>
<p>tip_rate = 0.18</p>
<p>tip = bill * tip_rate</p>
<p>tip =></p>
<p>bill + tip =></p>
<p></p>
<p>// Discount</p>
<p>original = 199.99</p>
<p>discount = 0.25</p>
<p>sale_price = original * (1 - discount)</p>
<p>sale_price =></p>
<p></p>
<p>// Growth rate</p>
<p>start = 1000</p>
<p>end = 1250</p>
<p>growth = (end - start) / start * 100</p>
<p>growth =></p>`,
  },
  {
    id: "geometry",
    name: "Geometry",
    icon: Ruler,
    description: "Areas, volumes, shapes",
    template: `<p><strong>Geometry</strong></p>
<p></p>
<p>// Circle</p>
<p>r = 7</p>
<p>area of circle radius 7 =></p>
<p>circumference of circle radius 7 =></p>
<p></p>
<p>// Rectangle</p>
<p>length = 12</p>
<p>width = 8</p>
<p>area = length * width</p>
<p>area =></p>
<p>perimeter = 2 * (length + width)</p>
<p>perimeter =></p>
<p></p>
<p>// Triangle</p>
<p>base = 10</p>
<p>height = 6</p>
<p>area of triangle 10 6 =></p>
<p></p>
<p>// Pythagorean theorem</p>
<p>a = 3</p>
<p>b = 4</p>
<p>hypotenuse of 3 and 4 =></p>
<p></p>
<p>// Sphere volume</p>
<p>volume of sphere radius 5 =></p>`,
  },
  {
    id: "statistics",
    name: "Statistics",
    icon: BarChart3,
    description: "Mean, median, std dev",
    template: `<p><strong>Statistics</strong></p>
<p></p>
<p>// Sample data</p>
<p>scores = [78, 85, 92, 88, 76, 95, 89, 82]</p>
<p></p>
<p>// Central tendency</p>
<p>avg(scores) =></p>
<p>median(scores) =></p>
<p>mode(scores) =></p>
<p></p>
<p>// Spread</p>
<p>min(scores) =></p>
<p>max(scores) =></p>
<p>range(scores) =></p>
<p>variance(scores) =></p>
<p>stddev(scores) =></p>
<p></p>
<p>// Aggregates</p>
<p>sum(scores) =></p>
<p>length(scores) =></p>`,
  },
  {
    id: "units",
    name: "Unit Conversion",
    icon: Ruler,
    description: "Length, weight, temp",
    template: `<p><strong>Unit Conversions</strong></p>
<p></p>
<p>// Length</p>
<p>5 km to miles =></p>
<p>100 feet to meters =></p>
<p>36 inches to cm =></p>
<p></p>
<p>// Weight</p>
<p>70 kg to lbs =></p>
<p>150 lbs to kg =></p>
<p></p>
<p>// Temperature</p>
<p>100 F to C =></p>
<p>37 C to F =></p>
<p>0 C to K =></p>
<p></p>
<p>// Time</p>
<p>2.5 hours to minutes =></p>
<p>90 minutes to hours =></p>
<p>1 week to hours =></p>
<p></p>
<p>// Data</p>
<p>1 GB to MB =></p>
<p>2048 KB to MB =></p>`,
  },
  {
    id: "dates",
    name: "Date Math",
    icon: Calendar,
    description: "Days, deadlines, ages",
    template: `<p><strong>Date Calculations</strong></p>
<p></p>
<p>// Current date</p>
<p>today =></p>
<p></p>
<p>// Future dates</p>
<p>tomorrow =></p>
<p>7 days from now =></p>
<p>30 days from now =></p>
<p>6 months from now =></p>
<p>1 year from now =></p>
<p></p>
<p>// Past dates</p>
<p>yesterday =></p>
<p>7 days ago =></p>
<p>30 days ago =></p>
<p></p>
<p>// Days until a date (YYYY-MM-DD)</p>
<p>days until 2026-12-25 =></p>`,
  },
  {
    id: "physics",
    name: "Physics",
    icon: Atom,
    description: "Constants and formulas",
    template: `<p><strong>Physics</strong></p>
<p></p>
<p>// Constants</p>
<p>c =></p>
<p>G =></p>
<p>h =></p>
<p></p>
<p>// Kinematics</p>
<p>v0 = 0</p>
<p>a = 9.8</p>
<p>t = 3</p>
<p>v = v0 + a * t</p>
<p>v =></p>
<p></p>
<p>distance = v0 * t + 0.5 * a * t^2</p>
<p>distance =></p>
<p></p>
<p>// Energy</p>
<p>mass = 2</p>
<p>velocity = 10</p>
<p>KE = 0.5 * mass * velocity^2</p>
<p>KE =></p>
<p></p>
<p>// Wave</p>
<p>frequency = 440</p>
<p>wavelength = c / frequency</p>
<p>wavelength =></p>`,
  },
  {
    id: "trigonometry",
    name: "Trigonometry",
    icon: Pi,
    description: "Sin, cos, tan, radians",
    template: `<p><strong>Trigonometry</strong></p>
<p></p>
<p>// Basic values</p>
<p>sin(pi/6) =></p>
<p>cos(pi/3) =></p>
<p>tan(pi/4) =></p>
<p></p>
<p>// Convert degrees to radians</p>
<p>deg = 45</p>
<p>rad = deg * pi / 180</p>
<p>rad =></p>
<p></p>
<p>// Right triangle</p>
<p>opposite = 3</p>
<p>hyp = 5</p>
<p>angle = asin(opposite / hyp)</p>
<p>angle =></p>
<p>angle * 180 / pi =></p>
<p></p>
<p>// Graph sin and cos</p>
<p>sin(x) =></p>
<p>cos(x) =></p>`,
  },
  {
    id: "functions",
    name: "Graphing",
    icon: TrendingUp,
    description: "Plot functions",
    template: `<p><strong>Function Graphing</strong></p>
<p></p>
<p>// Linear</p>
<p>2*x + 1 =></p>
<p></p>
<p>// Quadratic</p>
<p>x^2 =></p>
<p>x^2 - 4*x + 3 =></p>
<p></p>
<p>// Cubic</p>
<p>x^3 - 3*x =></p>
<p></p>
<p>// Trigonometric</p>
<p>sin(x) =></p>
<p>cos(x) =></p>
<p>sin(x) + cos(x) =></p>
<p></p>
<p>// Exponential</p>
<p>2^x =></p>
<p>exp(-x^2) =></p>
<p></p>
<p>// Absolute value</p>
<p>abs(x) =></p>`,
  },
  {
    id: "user-functions",
    name: "User Functions",
    icon: Pi,
    description: "Define your own",
    template: `<p><strong>User Functions</strong></p>
<p></p>
<p>// Single-line function</p>
<p>f(x) = x^2 + 2*x + 1</p>
<p>f(5) =></p>
<p></p>
<p>// Two parameters</p>
<p>add(a, b) = a + b</p>
<p>add(12, 30) =></p>
<p></p>
<p>// Multiline function (end to finish)</p>
<p>g(x) =</p>
<p>x^3 - 3*x + 2</p>
<p>end</p>
<p>g(2) =></p>`,
  },
  {
    id: "finance",
    name: "Finance",
    icon: Building2,
    description: "Interest, loans, savings",
    template: `<p><strong>Finance</strong></p>
<p></p>
<p>// Simple interest</p>
<p>principal = 10000</p>
<p>rate = 0.05</p>
<p>time = 3</p>
<p>interest = principal * rate * time</p>
<p>interest =></p>
<p></p>
<p>// Compound interest</p>
<p>n = 12</p>
<p>future = principal * (1 + rate/n)^(n*time)</p>
<p>future =></p>
<p></p>
<p>// Monthly payment</p>
<p>loan = 250000</p>
<p>annual_rate = 0.065</p>
<p>years = 30</p>
<p>r = annual_rate / 12</p>
<p>payments = years * 12</p>
<p>monthly = loan * (r * (1+r)^payments) / ((1+r)^payments - 1)</p>
<p>monthly =></p>`,
  },
]

export function TemplatesPanel({ onInsert }: TemplatesPanelProps) {
  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-2">
        <p className="text-xs text-muted-foreground mb-3">Click a template to load it into the editor</p>
        {TEMPLATES.map((template) => {
          const Icon = template.icon
          return (
            <Button
              key={template.id}
              variant="ghost"
              className="w-full justify-start h-auto py-3 px-3 hover:bg-muted/70"
              onClick={() => onInsert(template.template)}
            >
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Icon className="h-4 w-4 text-primary" />
                </div>
                <div className="text-left">
                  <div className="font-medium text-sm">{template.name}</div>
                  <div className="text-xs text-muted-foreground">{template.description}</div>
                </div>
              </div>
            </Button>
          )
        })}
      </div>
    </ScrollArea>
  )
}
