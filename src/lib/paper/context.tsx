"use client";

import { createContext, useContext } from "react";
import type { Answers, AnswerValue } from "./types";

/**
 * print: blank form, exactly what goes to the printer.
 * pen:   "no printer" mode, tick and write straight on screen.
 * read:  shows what the vision model read off the photo, in pen ink.
 */
export type PaperMode = "print" | "pen" | "read";

export type PaperState = {
  mode: PaperMode;
  answers: Answers;
  numbers: Record<string, number>;
  setAnswer: (id: string, value: AnswerValue) => void;
};

const PaperContext = createContext<PaperState>({ mode: "print", answers: {}, numbers: {}, setAnswer: () => {} });

export const PaperProvider = PaperContext.Provider;

export function usePaper() {
  return useContext(PaperContext);
}

export function useField<T extends AnswerValue>(id: string) {
  const { mode, answers, numbers, setAnswer } = usePaper();
  return {
    mode,
    value: answers[id] as T | undefined,
    no: numbers[id],
    editable: mode === "pen",
    inked: mode !== "print",
    set: (v: T | null) => setAnswer(id, v),
  };
}
