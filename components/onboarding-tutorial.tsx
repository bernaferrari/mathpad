"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sparkles,
  Calculator,
  TrendingUp,
  BarChart3,
  Variable,
  Lightbulb,
  ChevronRight,
  ChevronLeft,
  Play,
  X,
} from "lucide-react";

interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  example: string;
  icon: React.ReactNode;
  tip?: string;
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "welcome",
    title: "Welcome to MathPad!",
    description:
      "MathPad is a smart calculator that understands natural math. Write equations the way you think, and get instant results.",
    example: "",
    icon: <Sparkles className="h-8 w-8 text-primary" />,
    tip: "This tutorial takes about 2 minutes and will teach you everything you need to know.",
  },
  {
    id: "basics",
    title: "Basic Calculations",
    description:
      "Type any math expression and press Enter. Add => at the end to see the result inline.",
    example: `2 + 2 =>
10 * 5 =>
sqrt(144) =>`,
    icon: <Calculator className="h-8 w-8 text-primary" />,
    tip: "The => symbol tells MathPad to show the result.",
  },
  {
    id: "variables",
    title: "Variables",
    description:
      "Define variables to reuse values. They update everywhere when changed!",
    example: `price = 25
quantity = 4
total = price * quantity =>
tax = total * 0.08
total + tax =>`,
    icon: <Variable className="h-8 w-8 text-primary" />,
    tip: "Hover over a number and drag left/right to scrub and change its value!",
  },
  {
    id: "units",
    title: "Unit Conversions",
    description:
      "MathPad understands units. Mix and match, or convert between them.",
    example: `distance = 5km + 200m =>
5 km to miles =>
100 ft to m =>
temp = 72F to C =>`,
    icon: <TrendingUp className="h-8 w-8 text-primary" />,
    tip: "Supported: km, m, mi, ft, kg, lb, F, C, and many more!",
  },
  {
    id: "statistics",
    title: "Statistics & Arrays",
    description:
      "Work with lists of numbers. Calculate sums, averages, and more.",
    example: `scores = [85, 92, 78, 95, 88]
sum(scores) =>
avg(scores) =>
max(scores) =>
stdev(scores) =>`,
    icon: <BarChart3 className="h-8 w-8 text-primary" />,
    tip: "Arrays can be nested: [[1,2], [3,4]] for matrices",
  },
  {
    id: "graphing",
    title: "Graphing",
    description:
      "Plot functions to visualize your data. Click the graph icon to see the plot.",
    example: `sin(x) =>
x^2 - 4*x + 3 =>
plot([1, 4, 2, 5, 3]) =>`,
    icon: <TrendingUp className="h-8 w-8 text-primary" />,
    tip: "Use the Graphs panel in the sidebar to see all your plots.",
  },
  {
    id: "functions",
    title: "Custom Functions",
    description:
      "Define your own functions for reusable calculations.",
    example: `f(x) = x^2 + 2*x + 1
f(5) =>

area(r) = pi * r^2
area(5) =>`,
    icon: <Lightbulb className="h-8 w-8 text-primary" />,
    tip: "Functions can have multiple parameters: add(a, b) = a + b",
  },
];

interface OnboardingTutorialProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertExample: (example: string) => void;
}

export function OnboardingTutorial({
  isOpen,
  onClose,
  onInsertExample,
}: OnboardingTutorialProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const seen = localStorage.getItem("mathpad_onboarding_seen");
      setHasSeenOnboarding(!!seen);
    }
  }, []);

  const handleNext = () => {
    if (currentStep < ONBOARDING_STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      handleFinish();
    }
  };

  const handlePrevious = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleFinish = () => {
    localStorage.setItem("mathpad_onboarding_seen", "true");
    setHasSeenOnboarding(true);
    onClose();
  };

  const handleTryExample = () => {
    const step = ONBOARDING_STEPS[currentStep];
    if (step.example) {
      onInsertExample(step.example);
      handleFinish();
    }
  };

  const handleSkip = () => {
    localStorage.setItem("mathpad_onboarding_seen", "true");
    onClose();
  };

  const step = ONBOARDING_STEPS[currentStep];
  const isLastStep = currentStep === ONBOARDING_STEPS.length - 1;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleSkip()}>
      <DialogContent className="sm:max-w-[550px] p-0 gap-0">
        <DialogHeader className="p-6 pb-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {step.icon}
              <DialogTitle className="text-xl">{step.title}</DialogTitle>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleSkip}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <DialogDescription className="text-base mt-2">
            {step.description}
          </DialogDescription>
        </DialogHeader>

        <div className="p-6">
          {step.example && (
            <div className="bg-muted/50 rounded-lg p-4 font-mono text-sm whitespace-pre-wrap mb-4">
              {step.example}
            </div>
          )}

          {step.tip && (
            <div className="flex items-start gap-2 text-sm text-muted-foreground bg-primary/5 rounded-lg p-3 mb-4">
              <Lightbulb className="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
              <span>{step.tip}</span>
            </div>
          )}

          {/* Progress dots */}
          <div className="flex items-center justify-center gap-1.5 mb-4">
            {ONBOARDING_STEPS.map((_, i) => (
              <button
                key={i}
                className={`w-2 h-2 rounded-full transition-all ${
                  i === currentStep
                    ? "bg-primary w-6"
                    : i < currentStep
                    ? "bg-primary/50"
                    : "bg-muted"
                }`}
                onClick={() => setCurrentStep(i)}
              />
            ))}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              onClick={handlePrevious}
              disabled={currentStep === 0}
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              Back
            </Button>

            <div className="flex items-center gap-2">
              {step.example && (
                <Button variant="outline" onClick={handleTryExample}>
                  <Play className="h-4 w-4 mr-1" />
                  Try it
                </Button>
              )}
              <Button onClick={handleNext}>
                {isLastStep ? "Get Started" : "Next"}
                {!isLastStep && <ChevronRight className="h-4 w-4 ml-1" />}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Hook to check if onboarding should be shown
export function useOnboarding() {
  const [shouldShow, setShouldShow] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const seen = localStorage.getItem("mathpad_onboarding_seen");
      setShouldShow(!seen);
      setIsLoading(false);
    }
  }, []);

  const markSeen = () => {
    localStorage.setItem("mathpad_onboarding_seen", "true");
    setShouldShow(false);
  };

  const reset = () => {
    localStorage.removeItem("mathpad_onboarding_seen");
    setShouldShow(true);
  };

  return { shouldShow, isLoading, markSeen, reset };
}
