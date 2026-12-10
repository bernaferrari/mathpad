/**
 * Recursive-descent LaTeX -> MathPad conversion. Pure and zero-dependency:
 * runs on the main thread for paste interception and .tex import, so it must
 * never import the calculator.
 *
 * This module is the public API: latex-lexer tokenizes, latex-parser parses,
 * latex-convert handles lines, pastes and whole documents.
 */

export { looksLikeLatex } from "./latex-lexer"
export { latexToMathPad, convertPastedLatex, texDocumentToNotebook } from "./latex-convert"
