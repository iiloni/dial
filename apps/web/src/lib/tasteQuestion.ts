import { createStore } from './store';

/**
 * The brew that the app asks "How did it taste?" about, over whatever page is open. `TasteSheet` in
 * the shell shows it. Save sets it, and its Undo takes it back.
 */
export const tasteQuestion = createStore<{ id: string } | null>(null);

export const askTaste = (id: string) => tasteQuestion.set({ id });
export const closeTaste = (id?: string) => {
  if (id === undefined || tasteQuestion.get()?.id === id) tasteQuestion.set(null);
};
