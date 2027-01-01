/** The sign-in e-mail. The code is in the subject too, so a phone's notification is enough. */
export type MailLang = 'en' | 'uk' | 'pl';
export const MAIL: Record<MailLang, { subject(code: string): string; text(code: string, minutes: number): string }> = {
  en: {
    subject: (c) => `${c} is your Runefall code`,
    text: (c, m) => `Your code to sign in to Runefall: ${c}\n\nType it in the game. It works for ${m} minutes.\n\nDidn't ask for a code? Just ignore this e-mail: without the code nobody gets in.`,
  },
  uk: {
    subject: (c) => `${c}: твій код для Runefall`,
    text: (c, m) => `Твій код для входу в Runefall: ${c}\n\nВведи його у грі. Код діє ${m} хвилин.\n\nЦе не твій запит? Просто не зважай на цей лист: без коду ніхто не увійде.`,
  },
  pl: {
    subject: (c) => `${c} to Twój kod do Runefall`,
    text: (c, m) => `Twój kod logowania do Runefall: ${c}\n\nWpisz go w grze. Kod działa przez ${m} minut.\n\nTo nie Twoja prośba? Po prostu zignoruj tę wiadomość: bez kodu nikt się nie zaloguje.`,
  },
};
