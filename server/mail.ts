import { createTransport } from 'nodemailer';

/** Sends one letter. Throws if it can't be handed over. */
export type Mailer = (to: string, subject: string, text: string, html: string) => Promise<void>;

/** The game's own email account, from `.env`. Null as long as there is none. */
export function mailer(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  const { MAIL_HOST: host, MAIL_USER: user, MAIL_PASS: pass } = env;
  if (!host || !user || !pass) return null;
  const port = Number(env.MAIL_PORT ?? 465);
  const post = createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465,
    // Google shows its app passwords in four groups; they work without the spaces.
    auth: { user, pass: /^(\w{4} ){3}\w{4}$/.test(pass) ? pass.replaceAll(' ', '') : pass },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  });
  const from = { name: 'Bikle', address: env.MAIL_FROM || user };
  return async (to, subject, text, html) => void (await post.sendMail({ from, to: { name: '', address: to }, subject, text, html }));
}

/** What a letter is about: a new account, a new password, or why there is no code in it. */
export type Letter = 'new' | 'reset' | 'have' | 'none';
interface Words { code: string; new: string; reset: string; have: string; none: string; ignore: string }
const WORDS: Record<string, Words> = {
  en: { code: 'Your Bikle code', new: 'Type this code into the game to create your account. It works for 15 minutes.', reset: 'Type this code into the game to set a new password. It works for 15 minutes.', have: 'You already have a Bikle account with this address. Log in with your password or with Google, or press “Forgot your password?” in the game.', none: 'There is no Bikle account with this address yet. You can create one in the game.', ignore: 'Wasn’t you? Then you can ignore this email.' },
  es: { code: 'Tu código de Bikle', new: 'Escribe este código en el juego para crear tu cuenta. Vale durante 15 minutos.', reset: 'Escribe este código en el juego para poner una contraseña nueva. Vale durante 15 minutos.', have: 'Ya tienes una cuenta de Bikle con esta dirección. Entra con tu contraseña o con Google, o pulsa «¿Has olvidado tu contraseña?» en el juego.', none: 'Todavía no hay ninguna cuenta de Bikle con esta dirección. Puedes crear una en el juego.', ignore: '¿No has sido tú? Entonces puedes ignorar este correo.' },
  fr: { code: 'Ton code Bikle', new: 'Saisis ce code dans le jeu pour créer ton compte. Il est valable 15 minutes.', reset: 'Saisis ce code dans le jeu pour choisir un nouveau mot de passe. Il est valable 15 minutes.', have: 'Tu as déjà un compte Bikle avec cette adresse. Connecte-toi avec ton mot de passe ou avec Google, ou choisis « Mot de passe oublié ? » dans le jeu.', none: 'Il n’y a pas encore de compte Bikle avec cette adresse. Tu peux en créer un dans le jeu.', ignore: 'Ce n’était pas toi ? Alors ignore cet e-mail.' },
  de: { code: 'Dein Bikle-Code', new: 'Gib diesen Code im Spiel ein, um dein Konto anzulegen. Er gilt 15 Minuten.', reset: 'Gib diesen Code im Spiel ein, um ein neues Passwort zu setzen. Er gilt 15 Minuten.', have: 'Du hast mit dieser Adresse schon ein Bikle-Konto. Melde dich mit deinem Passwort oder mit Google an, oder wähle im Spiel „Passwort vergessen?“.', none: 'Mit dieser Adresse gibt es noch kein Bikle-Konto. Du kannst im Spiel eines anlegen.', ignore: 'Das warst nicht du? Dann ignoriere diese E-Mail einfach.' },
  pt: { code: 'Seu código do Bikle', new: 'Digite este código no jogo para criar sua conta. Ele vale por 15 minutos.', reset: 'Digite este código no jogo para definir uma nova senha. Ele vale por 15 minutos.', have: 'Você já tem uma conta do Bikle com este endereço. Entre com sua senha ou com o Google, ou toque em “Esqueceu a senha?” no jogo.', none: 'Ainda não existe uma conta do Bikle com este endereço. Você pode criar uma no jogo.', ignore: 'Não foi você? Então pode ignorar este e-mail.' },
  ar: { code: 'رمز Bikle الخاص بك', new: 'اكتب هذا الرمز في اللعبة لإنشاء حسابك. يعمل لمدة 15 دقيقة.', reset: 'اكتب هذا الرمز في اللعبة لتعيين كلمة مرور جديدة. يعمل لمدة 15 دقيقة.', have: 'لديك حساب Bikle بهذا العنوان بالفعل. سجّل الدخول بكلمة المرور أو عبر Google، أو اضغط «نسيت كلمة المرور؟» في اللعبة.', none: 'لا يوجد حساب Bikle بهذا العنوان بعد. يمكنك إنشاء حساب في اللعبة.', ignore: 'لم تكن أنت؟ يمكنك تجاهل هذه الرسالة.' },
};

/** Nothing in it comes from whoever asked for it, so nobody can send words of their own through it. */
export function letter(kind: Letter, code: string, lang: unknown): { subject: string; text: string; html: string } {
  const key = typeof lang === 'string' && Object.hasOwn(WORDS, lang) ? lang : 'en';
  const w = WORDS[key];
  return {
    subject: code ? `${w.code}: ${code}` : 'Bikle',
    text: [...(code ? [code] : []), w[kind], w.ignore].join('\n\n'),
    html: `<div dir="${key === 'ar' ? 'rtl' : 'ltr'}" style="background:#241a2a;padding:32px 16px;font-family:system-ui,sans-serif"><div style="max-width:420px;margin:0 auto;background:#fff9ec;color:#241a2a;border-radius:18px;padding:28px;text-align:center"><p style="margin:0;font-size:26px;font-weight:800">Bikle</p>${code ? `<p dir="ltr" style="margin:20px 0;font-size:38px;font-weight:800;letter-spacing:8px;background:#ffb534;border-radius:12px;padding:12px">${code}</p>` : ''}<p style="font-size:16px;line-height:1.5">${w[kind]}</p><p style="font-size:13px;color:#7a6672">${w.ignore}</p></div></div>`,
  };
}
