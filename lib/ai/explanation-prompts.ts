export const currentPromptVersion = "current-v1";

export const currentExplanationPrompt = "Explain only the repository evidence provided. Do not infer dependencies or mention files outside the supplied paths. Write a concise paragraph about the selected file in the context of every listed direct neighbour, or about the selected folder and its incoming dependencies. Use only inline code, bullets, and bold for formatting. Do not use headings.";

// Kept here for comparison only; production explanations use currentExplanationPrompt.
export const previousExplanationPrompt = "Explain what the selected repository file does. Use the supplied source code and dependency context to write a useful explanation. Keep it concise.";
