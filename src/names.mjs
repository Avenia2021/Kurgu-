// Who can do the work: the models to choose from and whose they are. The page loads this, too.
export const MODELS = [
  { id: 'sonnet', name: 'Claude, hızlı', by: 'claude' }, { id: 'opus', name: 'Claude, güçlü', by: 'claude' },
  { id: 'gpt', name: 'ChatGPT', by: 'gpt' }, { id: 'gemini', name: 'Gemini', by: 'gemini' },
];
export const byOf = (model) => MODELS.find((m) => m.id === model)?.by ?? 'claude';
// The name as Turkish needs it: of whom, to whom, whom. firm: who gets what it is told.
export const NAMES = {
  claude: { name: 'Claude', of: 'Claude’un', to: 'Claude’a', firm: 'Anthropic' },
  gpt: { name: 'ChatGPT', of: 'ChatGPT’nin', to: 'ChatGPT’ye', firm: 'OpenAI', at: 'OpenAI’a' },
  gemini: { name: 'Gemini', of: 'Gemini’nin', to: 'Gemini’ye', firm: 'Google', at: 'Google’a' },
};
export const namesOf = (by) => NAMES[by] ?? NAMES.claude;
