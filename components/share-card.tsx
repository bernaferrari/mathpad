"use client";

import { useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Share2, Download, Copy, Check, Twitter, Facebook, Linkedin, Image } from "lucide-react";

interface ShareCardProps {
  isOpen: boolean;
  onClose: () => void;
  expression: string;
  result: string;
  variables?: Record<string, number | number[]>;
}

export function ShareCard({
  isOpen,
  onClose,
  expression,
  result,
  variables = {},
}: ShareCardProps) {
  const [copied, setCopied] = useState(false);
  const [bgStyle, setBgStyle] = useState<"gradient" | "dark" | "light" | "colorful">("gradient");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const text = `${expression} = ${result}`;

  const handleCopyText = useCallback(async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);

  const handleDownloadImage = useCallback(async () => {
    // Generate image using canvas
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 600;
    const height = 300;
    canvas.width = width;
    canvas.height = height;

    // Background gradient
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    switch (bgStyle) {
      case "gradient":
        gradient.addColorStop(0, "#667eea");
        gradient.addColorStop(1, "#764ba2");
        break;
      case "dark":
        gradient.addColorStop(0, "#1a1a2e");
        gradient.addColorStop(1, "#16213e");
        break;
      case "light":
        gradient.addColorStop(0, "#f5f7fa");
        gradient.addColorStop(1, "#c3cfe2");
        break;
      case "colorful":
        gradient.addColorStop(0, "#f093fb");
        gradient.addColorStop(1, "#f5576c");
        break;
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    // Logo/Brand
    ctx.fillStyle = bgStyle === "light" ? "#666" : "rgba(255,255,255,0.8)";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.fillText("MathPad", 20, 35);

    // Expression
    ctx.fillStyle = bgStyle === "light" ? "#333" : "#fff";
    ctx.font = "24px 'SF Mono', 'Fira Code', monospace";
    ctx.fillText(expression, 30, 120);

    // Result
    ctx.fillStyle = bgStyle === "light" ? "#667eea" : "#ffd700";
    ctx.font = "bold 48px 'SF Mono', 'Fira Code', monospace";
    ctx.fillText(`= ${result}`, 30, 190);

    // Download
    const link = document.createElement("a");
    link.download = "mathpad-calculation.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  }, [expression, result, bgStyle]);

  const shareUrl = typeof window !== "undefined" ? window.location.href : "";

  const twitterShare = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
  const linkedinShare = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-5 w-5" />
            Share Calculation
          </DialogTitle>
          <DialogDescription>
            Share your calculation as an image, text, or on social media.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Preview */}
          <div
            className={`rounded-xl p-6 ${
              bgStyle === "gradient"
                ? "bg-gradient-to-br from-violet-500 to-purple-600"
                : bgStyle === "dark"
                ? "bg-slate-900"
                : bgStyle === "light"
                ? "bg-gray-100"
                : "bg-gradient-to-br from-pink-500 to-rose-500"
            }`}
          >
            <div
              className={`text-sm font-medium mb-4 ${
                bgStyle === "light" ? "text-gray-600" : "text-white/80"
              }`}
            >
              MathPad
            </div>
            <div
              className={`font-mono text-lg mb-2 ${
                bgStyle === "light" ? "text-gray-800" : "text-white"
              }`}
            >
              {expression}
            </div>
            <div
              className={`font-mono text-3xl font-bold ${
                bgStyle === "light" ? "text-violet-600" : "text-yellow-300"
              }`}
            >
              = {result}
            </div>
          </div>

          {/* Style selector */}
          <div className="flex items-center gap-2">
            <Label className="text-sm">Style:</Label>
            <div className="flex gap-1">
              {(["gradient", "dark", "light", "colorful"] as const).map((style) => (
                <Button
                  key={style}
                  variant={bgStyle === style ? "default" : "outline"}
                  size="sm"
                  onClick={() => setBgStyle(style)}
                  className="text-xs capitalize"
                >
                  {style}
                </Button>
              ))}
            </div>
          </div>

          {/* Copy text */}
          <div className="flex items-center gap-2">
            <Input value={text} readOnly className="font-mono text-sm" />
            <Button variant="outline" size="icon" onClick={handleCopyText}>
              {copied ? (
                <Check className="h-4 w-4 text-green-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <Button onClick={handleDownloadImage} className="flex-1">
              <Image className="h-4 w-4 mr-2" />
              Download Image
            </Button>
          </div>

          {/* Social */}
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button variant="outline" size="sm" asChild>
              <a href={twitterShare} target="_blank" rel="noopener noreferrer">
                <Twitter className="h-4 w-4 mr-1" />
                Twitter
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={linkedinShare} target="_blank" rel="noopener noreferrer">
                <Linkedin className="h-4 w-4 mr-1" />
                LinkedIn
              </a>
            </Button>
          </div>
        </div>

        {/* Hidden canvas for image generation */}
        <canvas ref={canvasRef} className="hidden" />
      </DialogContent>
    </Dialog>
  );
}

// Quick share button component
export function QuickShareButton({
  expression,
  result,
}: {
  expression: string;
  result: string;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        onClick={() => setIsOpen(true)}
      >
        <Share2 className="h-3 w-3" />
      </Button>
      <ShareCard
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        expression={expression}
        result={result}
      />
    </>
  );
}
