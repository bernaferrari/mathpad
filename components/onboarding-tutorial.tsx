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
import { Calculator, ListOrdered, FunctionSquare, X } from "lucide-react";

const STEPS = [
  {
    title: "Live results",
    description: "End any line with => to see the answer inline. Edit numbers anytime.",
    example: "price = 12.50\nqty = 4\ntotal = price * qty =>",
    icon: Calculator,
  },
  {
    title: "Lists & stats",
    description: "Use arrays like a lightweight spreadsheet — mean, sum, and more.",
    example: "scores = [88, 92, 79, 95]\navg = mean(scores) =>",
    icon: ListOrdered,
  },
  {
    title: "Functions",
    description: "Define f(x) = … once, call it anywhere. Type / for inserts.",
    example: "f(x) = x * x + 1\nf(5) =>",
    icon: FunctionSquare,
  },
];

export function OnboardingTutorial({
  forceOpen = false,
  onOpenChange,
}: {
  forceOpen?: boolean
  onOpenChange?: (open: boolean) => void
} = {}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true)
      setStep(0)
      return
    }
    const seen = localStorage.getItem("mathpad_onboarding_seen");
    if (!seen) setOpen(true);
  }, [forceOpen]);

  const setOpenBoth = (o: boolean) => {
    setOpen(o)
    onOpenChange?.(o)
  }

  const dismiss = () => {
    localStorage.setItem("mathpad_onboarding_seen", "true");
    setOpen(false);
    onOpenChange?.(false);
  };

  const Icon = STEPS[step].icon;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) dismiss(); else setOpenBoth(true) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2">
              <Icon className="h-5 w-5 text-primary" />
              {STEPS[step].title}
            </DialogTitle>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={dismiss}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          <DialogDescription>{STEPS[step].description}</DialogDescription>
        </DialogHeader>
        <pre className="rounded-md bg-muted p-3 text-xs font-mono whitespace-pre-wrap">
          {STEPS[step].example}
        </pre>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {step + 1} / {STEPS.length}
          </span>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" size="sm" onClick={() => setStep((s) => s - 1)}>
                Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button size="sm" onClick={() => setStep((s) => s + 1)}>
                Next
              </Button>
            ) : (
              <Button size="sm" onClick={dismiss}>
                Start writing
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
