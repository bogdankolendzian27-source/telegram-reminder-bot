import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// На Railway папка тому є постійною: дані переживуть нові розгортання.
const directory = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'reminders')
  : process.env.DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');
const file = path.join(directory, 'reminders.json');

async function readAll() {
  await mkdir(directory, { recursive: true });
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function saveAll(reminders) {
  await mkdir(directory, { recursive: true });
  const temporaryFile = `${file}.tmp`;
  await writeFile(temporaryFile, JSON.stringify(reminders, null, 2), 'utf8');
  await rename(temporaryFile, file);
}

export async function addReminder(reminder) {
  const reminders = await readAll();
  reminders.push(reminder);
  await saveAll(reminders);
}

export async function getReminders(chatId) {
  const reminders = await readAll();
  return reminders
    .filter((reminder) => reminder.chatId === chatId)
    .sort((a, b) => a.dueAt - b.dueAt);
}

export async function deleteReminder(chatId, id) {
  const reminders = await readAll();
  const remaining = reminders.filter((reminder) => !(reminder.chatId === chatId && reminder.id === id));
  if (remaining.length === reminders.length) return false;
  await saveAll(remaining);
  return true;
}

export async function takeDueReminders(now = Date.now()) {
  const reminders = await readAll();
  const due = reminders.filter((reminder) => reminder.dueAt <= now);
  if (due.length > 0) await saveAll(reminders.filter((reminder) => reminder.dueAt > now));
  return due;
}
