/**
 * Sentences the server actions and the client share. A `"use server"` module
 * may export only async functions, so they live here.
 */
export const SAVE_CONFLICT_MESSAGE = "Someone else changed this scenario too";
export const VERSION_GONE_MESSAGE = "This scenario was deleted";
/** An autosave that reached a setup made live meanwhile: the edit stays as a private trial. */
export const NOW_LIVE_MESSAGE = "This setup is live now. Your changes stay a trial until you apply them.";
/** "Apply to live" on a setup someone changed, or replaced, first. */
export const LIVE_MOVED_MESSAGE = "The live setup changed while you were here. Check the changes again.";
export const LIVE_DELETE_MESSAGE = "The live setup can't be deleted. Make another one live first.";
