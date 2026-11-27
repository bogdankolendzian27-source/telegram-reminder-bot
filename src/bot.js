import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { Telegraf } from 'telegraf';
import { addReminder, deleteReminder, getReminders, takeDueReminders } from './store.js';

let token = process.env.BOT_TOKEN;
if (!token || token.includes('ВСТАВ_СЮДИ')) {
  try {
    token = (await readFile(new URL('../TOKEN.txt', import.meta.url), 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
const timeZone = process.env.TIME_ZONE || 'Europe/Kyiv';

if (!token || token.includes('ВСТАВ_СЮДИ') || token.includes('replace_this')) {
  throw new Error('Додай токен від BotFather у файл TOKEN.txt.');
}

const bot = new Telegraf(token);

const helpText = `Я нагадаю тобі про важливе ⏰

Команди:
/add РРРР-ММ-ДД ГГ:ХХ | текст — нагадування на дату й час
/in хвилини | текст — нагадування через кілька хвилин
/list — список активних нагадувань
/delete номер — видалити нагадування

Приклади:
/add 2026-12-01 18:30 | Зробити домашнє завдання
/in 45 | Випити води

Часовий пояс: ${timeZone}`;

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatDate(timestamp) {
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(timestamp);
}

// Перетворює локальний час заданого часового поясу на Unix-час.
function parseKyivDate(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;

  // Intl враховує перехід на літній/зимовий час у вибраному поясі.
  const target = `${date} ${time}`;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  for (let offset = -840; offset <= 840; offset += 15) {
    const candidate = Date.UTC(year, month - 1, day, hour, minute) - offset * 60_000;
    const parts = Object.fromEntries(formatter.formatToParts(candidate)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]));
    const displayed = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
    if (displayed === target) return candidate;
  }
  return null;
}

bot.start((ctx) => ctx.reply(`Привіт! ${helpText}`));
bot.command('help', (ctx) => ctx.reply(helpText));

bot.command('add', async (ctx) => {
  const match = ctx.message.text.match(/^\/add\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s*\|\s*(.+)$/s);
  if (!match) return ctx.reply('Формат: /add 2026-12-01 18:30 | Текст нагадування');

  const dueAt = parseKyivDate(match[1], match[2]);
  const text = match[3].trim();
  if (!dueAt || dueAt <= Date.now() || !text) return ctx.reply('Перевір дату, час і текст. Час має бути в майбутньому.');

  const reminder = { id: makeId(), chatId: ctx.chat.id, text, dueAt };
  await addReminder(reminder);
  return ctx.reply(`Готово! Нагадаю ${formatDate(dueAt)}: ${text}`);
});

bot.command('in', async (ctx) => {
  const match = ctx.message.text.match(/^\/in\s+(\d+)\s*\|\s*(.+)$/s);
  if (!match) return ctx.reply('Формат: /in 30 | Текст нагадування');
  const minutes = Number(match[1]);
  const text = match[2].trim();
  if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525_600 || !text) {
    return ctx.reply('Вкажи від 1 до 525 600 хвилин і текст нагадування.');
  }

  const dueAt = Date.now() + minutes * 60_000;
  await addReminder({ id: makeId(), chatId: ctx.chat.id, text, dueAt });
  return ctx.reply(`Готово! Нагадаю ${formatDate(dueAt)}: ${text}`);
});

bot.command('list', async (ctx) => {
  const reminders = await getReminders(ctx.chat.id);
  if (!reminders.length) return ctx.reply('Активних нагадувань поки немає.');
  const lines = reminders.map((reminder, index) => `${index + 1}. ${formatDate(reminder.dueAt)} — ${reminder.text}\n   ID: ${reminder.id}`);
  return ctx.reply(`Твої нагадування:\n\n${lines.join('\n\n')}`);
});

bot.command('delete', async (ctx) => {
  const id = ctx.message.text.replace(/^\/delete\s*/, '').trim();
  if (!id) return ctx.reply('Скопіюй ID зі списку: /delete 123456-abcde');
  const wasDeleted = await deleteReminder(ctx.chat.id, id);
  return ctx.reply(wasDeleted ? 'Нагадування видалено.' : 'Не знайшов нагадування з таким ID.');
});

async function deliverDueReminders() {
  const due = await takeDueReminders();
  for (const reminder of due) {
    try {
      await bot.telegram.sendMessage(reminder.chatId, `🔔 Нагадування\n\n${reminder.text}`);
    } catch (error) {
      console.error(`Не вдалося надіслати нагадування ${reminder.id}:`, error.message);
    }
  }
}

setInterval(() => deliverDueReminders().catch(console.error), 15_000);
deliverDueReminders().catch(console.error);

bot.launch().then(() => console.log(`Бот запущений. Часовий пояс: ${timeZone}`));
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
