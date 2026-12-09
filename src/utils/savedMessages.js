const STORAGE_KEY = 'messenger_saved_messages';
const MAX_SAVED_MESSAGES = 200;

/**
 * Safely loads saved WhatsApp/alert messages from localStorage.
 */
export function loadSavedMessages() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m) => m && typeof m === 'object' && typeof m.content === 'string');
  } catch {
    return [];
  }
}

/**
 * Saves the full list of messages to localStorage safely.
 */
export function persistSavedMessages(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_MESSAGES)));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Appends a new message to saved history and returns the updated array.
 */
export function appendSavedMessage({ title, content, tab }) {
  if (!content || !String(content).trim()) return loadSavedMessages();
  const current = loadSavedMessages();
  const newMsg = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    date: new Date().toISOString(),
    title: String(title || 'Message'),
    content: String(content),
    tab: String(tab || 'transport'),
  };
  const next = [newMsg, ...current].slice(0, MAX_SAVED_MESSAGES);
  persistSavedMessages(next);
  return next;
}

/**
 * Formats a date string/object into local YYYY-MM-DD without throwing on invalid dates.
 */
export function toLocalDateYmd(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
