import type { Locale } from '@foroz/contracts';

/**
 * Email text per language. Dari and Pashto are drafts awaiting native-speaker
 * review, like apps/web/messages. Plain text only: it renders everywhere and
 * keeps the code easy to copy on any phone.
 */
const signInCode: Record<Locale, (code: string) => { subject: string; text: string }> = {
  en: (code) => ({
    subject: `${code} is your FOROZ sign-in code`,
    text: `Your FOROZ sign-in code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.`,
  }),
  'fa-AF': (code) => ({
    subject: `کد ورود شما به FOROZ: ${code}`,
    text: `کد ورود شما به FOROZ:\n${code}\n\nاین کد پس از ۱۰ دقیقه باطل می‌شود. اگر شما آن را درخواست نکرده‌اید، این ایمیل را نادیده بگیرید.`,
  }),
  ps: (code) => ({
    subject: `FOROZ ته د ننوتلو کوډ: ${code}`,
    text: `FOROZ ته ستاسو د ننوتلو کوډ:\n${code}\n\nدا کوډ له ۱۰ دقیقو وروسته باطلېږي. که تاسو دا نه وي غوښتی، دا برېښنالیک له پامه وغورځوئ.`,
  }),
};

export function renderSignInCode(locale: Locale, code: string) {
  return signInCode[locale](code);
}

interface Received { name: string; programName: string; organizationName: string }

const applicationReceived: Record<Locale, (r: Received) => { subject: string; text: string }> = {
  en: (r) => ({
    subject: `We received your application: ${r.programName}`,
    text: `Hello ${r.name},\n\nThank you for applying to ${r.programName} at ${r.organizationName}. We have received your application.\n\nWe will email you when there is a decision. You can see what you sent at any time by signing in with this email address.`,
  }),
  'fa-AF': (r) => ({
    subject: `درخواست شما دریافت شد: ${r.programName}`,
    text: `سلام ${r.name}،\n\nاز این‌که برای ${r.programName} در ${r.organizationName} درخواست داده‌اید سپاس‌گزاریم. درخواست شما دریافت شد.\n\nهنگامی که تصمیمی گرفته شود به شما ایمیل می‌فرستیم. هر زمان می‌توانید با ورود با همین ایمیل، آن‌چه را فرستاده‌اید ببینید.`,
  }),
  ps: (r) => ({
    subject: `ستاسو غوښتنلیک ترلاسه شو: ${r.programName}`,
    text: `سلام ${r.name}،\n\nمننه چې د ${r.organizationName} په ${r.programName} کې مو غوښتنلیک ورکړ. ستاسو غوښتنلیک ترلاسه شو.\n\nکله چې پرېکړه وشي، تاسو ته به برېښنالیک درولېږو. هر وخت کولی شئ په همدې برېښنالیک د ننوتلو سره هغه څه وګورئ چې مو لېږلي دي.`,
  }),
};

export function renderApplicationReceived(locale: Locale, r: Received) {
  return applicationReceived[locale](r);
}

interface Assigned { programName: string; label: string; link: string }

/** Staff email: English-first like the staff screens, with Dari and Pashto drafts. */
const reviewAssigned: Record<Locale, (a: Assigned) => { subject: string; text: string }> = {
  en: (a) => ({
    subject: `Application ${a.label} is ready for your review`,
    text: `You have been asked to review application ${a.label} for ${a.programName}.\n\nOpen it here: ${a.link}`,
  }),
  'fa-AF': (a) => ({
    subject: `درخواست ${a.label} آمادهٔ بررسی شماست`,
    text: `از شما خواسته شده است درخواست ${a.label} را برای ${a.programName} بررسی کنید.\n\nاین‌جا باز کنید: ${a.link}`,
  }),
  ps: (a) => ({
    subject: `غوښتنلیک ${a.label} ستاسو کتنې ته چمتو دی`,
    text: `تاسو څخه غوښتل شوي چې د ${a.programName} لپاره غوښتنلیک ${a.label} وګورئ.\n\nدلته یې پرانیزئ: ${a.link}`,
  }),
};

export function renderReviewAssigned(locale: Locale, a: Assigned) {
  return reviewAssigned[locale](a);
}

interface Released {
  name: string; programName: string; organizationName: string;
  outcome: 'selected' | 'waitlisted' | 'rejected'; link: string; deadline: string | null;
}

/** The decision itself, in the applicant's language. A rejection is said kindly and plainly. */
const decisionReleased: Record<Locale, (r: Released) => { subject: string; text: string }> = {
  en: (r) => ({
    selected: {
      subject: `You have been offered a place: ${r.programName}`,
      text: `Hello ${r.name},\n\nCongratulations! ${r.organizationName} is offering you a place in ${r.programName}.\n\nPlease accept or decline${r.deadline ? ` by ${r.deadline}` : ''}: ${r.link}\n\nIf you do not answer in time, the place may be offered to someone else.`,
    },
    waitlisted: {
      subject: `You are on the waiting list: ${r.programName}`,
      text: `Hello ${r.name},\n\nThank you for applying to ${r.programName} at ${r.organizationName}. All places are offered for now, and you are on the waiting list. If a place becomes free, we will email you.\n\nYou can check your application at any time: ${r.link}`,
    },
    rejected: {
      subject: `Your application to ${r.programName}`,
      text: `Hello ${r.name},\n\nThank you for applying to ${r.programName} at ${r.organizationName}. We had more applicants than places, and we are not able to offer you a place this time.\n\nWe hope you will apply to a future program.`,
    },
  })[r.outcome],
  'fa-AF': (r) => ({
    selected: {
      subject: `برای شما جای پیشنهاد شده است: ${r.programName}`,
      text: `سلام ${r.name}،\n\nتبریک! ${r.organizationName} در ${r.programName} برای شما جای پیشنهاد می‌کند.\n\nلطفاً${r.deadline ? ` تا ${r.deadline}` : ''} بپذیرید یا رد کنید: ${r.link}\n\nاگر به‌موقع پاسخ ندهید، ممکن است این جای به شخص دیگری پیشنهاد شود.`,
    },
    waitlisted: {
      subject: `شما در فهرست انتظار هستید: ${r.programName}`,
      text: `سلام ${r.name}،\n\nاز درخواست شما برای ${r.programName} در ${r.organizationName} سپاس‌گزاریم. اکنون همهٔ جای‌ها پیشنهاد شده و شما در فهرست انتظار هستید. اگر جایی خالی شود، به شما ایمیل می‌فرستیم.\n\nهر زمان می‌توانید درخواست خود را ببینید: ${r.link}`,
    },
    rejected: {
      subject: `درخواست شما برای ${r.programName}`,
      text: `سلام ${r.name}،\n\nاز درخواست شما برای ${r.programName} در ${r.organizationName} سپاس‌گزاریم. شمار درخواست‌دهندگان از جای‌ها بیشتر بود و این بار نمی‌توانیم برای شما جای پیشنهاد کنیم.\n\nامیدواریم برای برنامه‌های آینده درخواست دهید.`,
    },
  })[r.outcome],
  ps: (r) => ({
    selected: {
      subject: `تاسو ته ځای وړاندې شوی: ${r.programName}`,
      text: `سلام ${r.name}،\n\nمبارک شه! ${r.organizationName} تاسو ته په ${r.programName} کې ځای وړاندې کوي.\n\nمهرباني وکړئ${r.deadline ? ` تر ${r.deadline} پورې` : ''} یې ومنئ یا یې رد کړئ: ${r.link}\n\nکه په وخت ځواب ورنه کړئ، ښايي دا ځای بل چا ته وړاندې شي.`,
    },
    waitlisted: {
      subject: `تاسو د انتظار په لست کې یاست: ${r.programName}`,
      text: `سلام ${r.name}،\n\nد ${r.organizationName} په ${r.programName} کې د غوښتنلیک له امله مننه. اوس ټول ځایونه وړاندې شوي او تاسو د انتظار په لست کې یاست. که کوم ځای خالي شي، تاسو ته به برېښنالیک درولېږو.\n\nهر وخت کولی شئ خپل غوښتنلیک وګورئ: ${r.link}`,
    },
    rejected: {
      subject: `د ${r.programName} لپاره ستاسو غوښتنلیک`,
      text: `سلام ${r.name}،\n\nد ${r.organizationName} په ${r.programName} کې د غوښتنلیک له امله مننه. غوښتونکي له ځایونو ډېر وو او دا ځل تاسو ته ځای نه شو وړاندې کولی.\n\nهیله ده چې راتلونکو پروګرامونو ته غوښتنلیک ورکړئ.`,
    },
  })[r.outcome],
};

export function renderDecisionReleased(locale: Locale, r: Released) {
  return decisionReleased[locale](r);
}

interface Welcome {
  name: string; programName: string; organizationName: string; link: string;
  /** Cohort name and its start date already formatted in the participant's language, if placed. */
  cohortName: string | null; starts: string | null;
}

/** Sent after an offer is accepted. Dari and Pashto are drafts awaiting a native-speaker review. */
const enrollmentWelcome: Record<Locale, (w: Welcome) => { subject: string; text: string }> = {
  en: (w) => ({
    subject: `Welcome to ${w.programName}`,
    text: `Hello ${w.name},\n\nYou have accepted your place in ${w.programName} at ${w.organizationName}. Welcome!\n\n${
      w.cohortName
        ? `Your group is ${w.cohortName}${w.starts ? `, starting on ${w.starts}` : ''}.`
        : 'The program team will place you in a group and let you know.'
    }\n\nYou can see your place in the program at any time: ${w.link}`,
  }),
  'fa-AF': (w) => ({
    subject: `به ${w.programName} خوش آمدید`,
    text: `سلام ${w.name}،\n\nشما جای خود را در ${w.programName} در ${w.organizationName} پذیرفتید. خوش آمدید!\n\n${
      w.cohortName
        ? `گروه شما ${w.cohortName} است${w.starts ? ` و در ${w.starts} آغاز می‌شود` : ''}.`
        : 'تیم برنامه شما را در یک گروه جای می‌دهد و به شما خبر می‌دهد.'
    }\n\nهر زمان می‌توانید جای خود را در برنامه ببینید: ${w.link}`,
  }),
  ps: (w) => ({
    subject: `${w.programName} ته ښه راغلاست`,
    text: `سلام ${w.name}،\n\nتاسو د ${w.organizationName} په ${w.programName} کې خپل ځای ومنه. ښه راغلاست!\n\n${
      w.cohortName
        ? `ستاسو ډله ${w.cohortName} ده${w.starts ? ` او په ${w.starts} پیلېږي` : ''}.`
        : 'د پروګرام ټیم به تاسو په یوه ډله کې ځای کړي او خبر به مو کړي.'
    }\n\nهر وخت کولی شئ په پروګرام کې خپل ځای وګورئ: ${w.link}`,
  }),
};

export function renderEnrollmentWelcome(locale: Locale, w: Welcome) {
  return enrollmentWelcome[locale](w);
}

/** Details already formatted for the reader: `when` in their language and the program's zone, named. */
interface SessionMail {
  name: string; title: string; programName: string; organizationName: string;
  when: string; /** Already written in the reader's digits. */ minutes: string; location: string; link: string;
}

const placeLine: Record<Locale, (location: string) => string> = {
  en: (l) => (/^https?:\/\//i.test(l) ? `Join here: ${l}` : `Place: ${l}`),
  'fa-AF': (l) => (/^https?:\/\//i.test(l) ? `لینک پیوستن: ${l}` : `جای: ${l}`),
  ps: (l) => (/^https?:\/\//i.test(l) ? `د ګډون لینک: ${l}` : `ځای: ${l}`),
};
const place = (locale: Locale, location: string) => (location ? `\n${placeLine[locale](location)}` : '');

const sessionReminder: Record<Locale, (s: SessionMail) => { subject: string; text: string }> = {
  en: (s) => ({
    subject: `Reminder: ${s.title}, ${s.when}`,
    text: `Hello ${s.name},\n\nThis is a reminder of your next session in ${s.programName} (${s.organizationName}).\n\n${s.title}\n${s.when}, ${s.minutes} minutes${place('en', s.location)}\n\nAll your sessions: ${s.link}`,
  }),
  'fa-AF': (s) => ({
    subject: `یادآوری: ${s.title}، ${s.when}`,
    text: `سلام ${s.name}،\n\nیادآوری جلسهٔ بعدی شما در ${s.programName} (${s.organizationName}).\n\n${s.title}\n${s.when}، ${s.minutes} دقیقه${place('fa-AF', s.location)}\n\nهمهٔ جلسه‌های شما: ${s.link}`,
  }),
  ps: (s) => ({
    subject: `یادونه: ${s.title}، ${s.when}`,
    text: `سلام ${s.name}،\n\nدا په ${s.programName} (${s.organizationName}) کې ستاسو د راتلونکې غونډې یادونه ده.\n\n${s.title}\n${s.when}، ${s.minutes} دقیقې${place('ps', s.location)}\n\nستاسو ټولې غونډې: ${s.link}`,
  }),
};

export function renderSessionReminder(locale: Locale, s: SessionMail) {
  return sessionReminder[locale](s);
}

export type SessionChange = 'cancelled' | 'moved' | 'restored';

/** `previous`: the old time, when the session moved. */
const sessionChanged: Record<Locale, (s: SessionMail & { change: SessionChange; previous: string | null }) => { subject: string; text: string }> = {
  en: (s) => ({
    subject: { cancelled: `Cancelled: ${s.title}, ${s.when}`, moved: `New time: ${s.title}, ${s.when}`, restored: `Back on: ${s.title}, ${s.when}` }[s.change],
    text: `Hello ${s.name},\n\n${{
      cancelled: `The session "${s.title}" in ${s.programName} on ${s.when} has been cancelled.`,
      moved: `The session "${s.title}" in ${s.programName} has moved${s.previous ? ` from ${s.previous}` : ''}.\n\nNew time: ${s.when}, ${s.minutes} minutes${place('en', s.location)}`,
      restored: `The session "${s.title}" in ${s.programName} will take place after all.\n\n${s.when}, ${s.minutes} minutes${place('en', s.location)}`,
    }[s.change]}\n\nAll your sessions: ${s.link}`,
  }),
  'fa-AF': (s) => ({
    subject: { cancelled: `لغو شد: ${s.title}، ${s.when}`, moved: `زمان تازه: ${s.title}، ${s.when}`, restored: `برگزار می‌شود: ${s.title}، ${s.when}` }[s.change],
    text: `سلام ${s.name}،\n\n${{
      cancelled: `جلسهٔ «${s.title}» در ${s.programName} در ${s.when} لغو شد.`,
      moved: `زمان جلسهٔ «${s.title}» در ${s.programName}${s.previous ? ` از ${s.previous}` : ''} تغییر کرد.\n\nزمان تازه: ${s.when}، ${s.minutes} دقیقه${place('fa-AF', s.location)}`,
      restored: `جلسهٔ «${s.title}» در ${s.programName} با این حال برگزار می‌شود.\n\n${s.when}، ${s.minutes} دقیقه${place('fa-AF', s.location)}`,
    }[s.change]}\n\nهمهٔ جلسه‌های شما: ${s.link}`,
  }),
  ps: (s) => ({
    subject: { cancelled: `لغوه شوه: ${s.title}، ${s.when}`, moved: `نوی وخت: ${s.title}، ${s.when}`, restored: `بیا کېږي: ${s.title}، ${s.when}` }[s.change],
    text: `سلام ${s.name}،\n\n${{
      cancelled: `په ${s.programName} کې د ${s.when} غونډه «${s.title}» لغوه شوه.`,
      moved: `په ${s.programName} کې د «${s.title}» غونډې وخت${s.previous ? ` له ${s.previous} څخه` : ''} بدل شو.\n\nنوی وخت: ${s.when}، ${s.minutes} دقیقې${place('ps', s.location)}`,
      restored: `په ${s.programName} کې غونډه «${s.title}» بیا هم جوړېږي.\n\n${s.when}، ${s.minutes} دقیقې${place('ps', s.location)}`,
    }[s.change]}\n\nستاسو ټولې غونډې: ${s.link}`,
  }),
};

export function renderSessionChanged(locale: Locale, s: SessionMail & { change: SessionChange; previous: string | null }) {
  return sessionChanged[locale](s);
}

interface CertificateMail { name: string; programName: string; organizationName: string; code: string; link: string; verifyLink: string }

const certificateIssued: Record<Locale, (c: CertificateMail) => { subject: string; text: string }> = {
  en: (c) => ({
    subject: `Congratulations: you completed ${c.programName}`,
    text: `Hello ${c.name},\n\nCongratulations on completing ${c.programName} at ${c.organizationName}. Your certificate is ready.\n\nView and print it: ${c.link}\n\nVerification code: ${c.code}\nAnyone you give this code to can check your certificate at ${c.verifyLink}. Your name is shown there only if you choose to show it.`,
  }),
  'fa-AF': (c) => ({
    subject: `تبریک: شما ${c.programName} را تکمیل کردید`,
    text: `سلام ${c.name}،\n\nتکمیل ${c.programName} در ${c.organizationName} را به شما تبریک می‌گوییم. تصدیق‌نامهٔ شما آماده است.\n\nدیدن و چاپ آن: ${c.link}\n\nکد تأیید: ${c.code}\nهر کسی که این کد را به او بدهید می‌تواند تصدیق‌نامهٔ شما را در ${c.verifyLink} بررسی کند. نام شما تنها در صورتی آن‌جا نشان داده می‌شود که خودتان بخواهید.`,
  }),
  ps: (c) => ({
    subject: `مبارک شه: تاسو ${c.programName} بشپړ کړ`,
    text: `سلام ${c.name}،\n\nد ${c.organizationName} د ${c.programName} بشپړول درته مبارک وي. ستاسو سند چمتو دی.\n\nکتل او چاپول یې: ${c.link}\n\nد تایید کوډ: ${c.code}\nهر څوک چې دا کوډ ورکړئ، کولی شي ستاسو سند په ${c.verifyLink} کې وګوري. ستاسو نوم هلته یوازې هغه وخت ښکاري چې تاسو یې وغواړئ.`,
  }),
};

export function renderCertificateIssued(locale: Locale, c: CertificateMail) {
  return certificateIssued[locale](c);
}

interface CertificateRevokedMail { name: string; programName: string; organizationName: string; code: string; link: string }

const certificateRevoked: Record<Locale, (c: CertificateRevokedMail) => { subject: string; text: string }> = {
  en: (c) => ({
    subject: `Your ${c.programName} certificate was withdrawn`,
    text: `Hello ${c.name},\n\n${c.organizationName} has withdrawn your certificate for ${c.programName} (code ${c.code}). It is no longer valid, and anyone who checks the code will see that.\n\nIf a corrected certificate is issued, you will get a separate email. If you think this is a mistake, please contact the program.\n\nYour programs: ${c.link}`,
  }),
  'fa-AF': (c) => ({
    subject: `تصدیق‌نامهٔ ${c.programName} شما پس گرفته شد`,
    text: `سلام ${c.name}،\n\n${c.organizationName} تصدیق‌نامهٔ ${c.programName} شما (کد ${c.code}) را پس گرفته است. این تصدیق‌نامه دیگر معتبر نیست و هر کسی که کد را بررسی کند این را می‌بیند.\n\nاگر تصدیق‌نامهٔ اصلاح‌شده‌ای صادر شود، ایمیل جداگانه‌ای دریافت می‌کنید. اگر فکر می‌کنید اشتباهی شده، لطفاً با برنامه تماس بگیرید.\n\nبرنامه‌های شما: ${c.link}`,
  }),
  ps: (c) => ({
    subject: `ستاسو د ${c.programName} سند بېرته واخیستل شو`,
    text: `سلام ${c.name}،\n\n${c.organizationName} ستاسو د ${c.programName} سند (کوډ ${c.code}) بېرته اخیستی دی. دا سند نور د اعتبار وړ نه دی، او هر څوک چې کوډ وګوري دا به وویني.\n\nکه سم شوی سند صادر شي، جلا برېښنالیک به درته راشي. که فکر کوئ چې تېروتنه شوې، مهرباني وکړئ له پروګرام سره اړیکه ونیسئ.\n\nستاسو پروګرامونه: ${c.link}`,
  }),
};

export function renderCertificateRevoked(locale: Locale, c: CertificateRevokedMail) {
  return certificateRevoked[locale](c);
}
