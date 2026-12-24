import nodemailer from 'nodemailer'

export type MailKind = 'verify' | 'reset' | 'exists'
export type SendMail = (to: string, kind: MailKind, locale: 'fr' | 'en', code?: string) => Promise<void>

const TEXT = {
  fr: {
    verify: ['Votre code Last One', (c: string) => `Votre code pour créer votre compte Last One : ${c}\n\nIl est valable 15 minutes. Si vous n'avez rien demandé, ignorez ce message.`],
    reset: ['Nouveau mot de passe Last One', (c: string) => `Votre code pour changer de mot de passe : ${c}\n\nIl est valable 15 minutes. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.`],
    exists: ['Vous avez déjà un compte Last One', () => `Un compte Last One existe déjà avec cette adresse. Connectez-vous, ou choisissez « Mot de passe oublié » dans l'appli.\n\nSi vous n'avez rien demandé, ignorez ce message.`],
  },
  en: {
    verify: ['Your Last One code', (c: string) => `Your code to create your Last One account: ${c}\n\nIt is valid for 15 minutes. If you did not ask for it, ignore this message.`],
    reset: ['New Last One password', (c: string) => `Your code to change your password: ${c}\n\nIt is valid for 15 minutes. If you did not ask for it, ignore this message: your password stays the same.`],
    exists: ['You already have a Last One account', () => `A Last One account already exists for this address. Sign in, or choose “Forgot password” in the app.\n\nIf you did not ask for this, ignore this message.`],
  },
} as const

export function smtpMailer(url: string, from: string): SendMail {
  const transport = nodemailer.createTransport(url)
  return async (to, kind, locale, code = '') => {
    const [subject, body] = TEXT[locale][kind]
    // Objet d'adresse et non chaîne : aucun risque d'ajouter un second destinataire.
    await transport.sendMail({ from, to: { name: '', address: to }, subject, text: body(code) })
  }
}
