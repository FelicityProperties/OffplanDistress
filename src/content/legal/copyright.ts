import { contactBulletsAr, contactBulletsEn, contactBulletsZh, iso, LEGAL_UPDATED, OP } from "./brand";
import type { LegalContent } from "./types";

// Copyright and reports: what belongs to whom, and how to report a page that is wrong or uses someone's work. Keep
// section ids and order identical in every language.

export const copyrightPage: LegalContent = {
  en: {
    title: "Copyright and reports",
    updated: LEGAL_UPDATED,
    summary: `If something on ${OP.site} uses your work or your photo without permission, or if a page is wrong, tell us where it is and why. If you are right, we correct it or take it down.`,
    sections: [
      {
        id: "ownership",
        heading: "What belongs to whom",
        paragraphs: [
          `The ${OP.site} name, website, software, text and design belong to ${OP.company} or to those who license them to us. Please do not copy them without asking.`,
          "Pictures, renders, floor plans and brochures of projects belong to the developers or to whoever supplied them, and developers’ names and logos are their own trademarks. We show them to present the projects. Sellers keep ownership of the photographs they upload, as our Terms of Use explain.",
        ],
      },
      {
        id: "report",
        heading: "How to report something",
        paragraphs: [`Write to ${OP.email}. Please tell us:`],
        bullets: [
          "your name and how we can reach you, or whom you speak for",
          "the address of the page, or a screenshot",
          "what is wrong: your work used without permission, a listing you did not agree to, a wrong price or fact, or your personal details",
          "if it is your work, a link to the original or other proof that it is yours",
          "that what you write is true, and that you are the owner or may act for the owner",
        ],
      },
      {
        id: "what-we-do",
        heading: "What we do then",
        paragraphs: [
          "We read every report. If it holds up, we correct the page or take the item down. If something is missing, we ask you for it.",
        ],
      },
      {
        id: "by-mistake",
        heading: "If something of yours was taken down by mistake",
        paragraphs: ["Write to us and explain why it may be shown, for example with a licence or a permission. We look again."],
      },
      {
        id: "personal-details",
        heading: "Your personal details",
        paragraphs: ["If a page shows something about you, our Privacy Policy explains what you can ask for."],
      },
      {
        id: "false-reports",
        heading: "False reports",
        paragraphs: [
          "Please report only what you believe is right. Someone who knowingly makes a false report may be liable for the damage it causes.",
        ],
      },
      {
        id: "contact",
        heading: "Contact us",
        paragraphs: [`Reports can be sent to ${OP.company}:`],
        bullets: contactBulletsEn,
      },
    ],
  },

  ar: {
    title: "حقوق النشر والبلاغات",
    updated: LEGAL_UPDATED,
    summary: `إذا كان في ${iso(OP.site)} ما يستخدم عملك أو صورتك دون إذن، أو إذا كانت إحدى الصفحات تتضمّن خطأً، فأخبرنا بمكانه وبالسبب. وإذا كنت على حق، نصحّحه أو نزيله.`,
    sections: [
      {
        id: "ownership",
        heading: "لمن تعود الحقوق",
        paragraphs: [
          `اسم ${iso(OP.site)} والموقع والبرمجيات والنصوص والتصميم ملك لشركة ${OP.companyAr} أو لمن رخّصها لنا. يُرجى عدم نسخها دون إذن.`,
          "صور المشاريع ورسوماتها ومخططاتها وكتيّباتها ملك للمطوّرين أو لمن زوّدنا بها، وأسماء المطوّرين وشعاراتهم علامات تجارية خاصة بهم. ونعرضها للتعريف بالمشاريع. ويحتفظ البائعون بملكية الصور التي يرفعونها، كما توضّح شروط الاستخدام.",
        ],
      },
      {
        id: "report",
        heading: "كيف تقدّم بلاغاً",
        paragraphs: [`اكتب إلينا على ${OP.emailAr}، وأخبرنا بما يلي:`],
        bullets: [
          "اسمك وكيف نتواصل معك، أو من تمثّله",
          "عنوان الصفحة أو لقطة شاشة",
          "ما الخطأ: استخدام عملك دون إذن، أو إعلان لم توافق عليه، أو سعر أو معلومة غير صحيحة، أو بياناتك الشخصية",
          "إذا كان العمل لك، رابط للأصل أو إثبات آخر على أنه لك",
          "أن ما تكتبه صحيح، وأنك المالك أو مخوّل بالتصرف نيابةً عنه",
        ],
      },
      {
        id: "what-we-do",
        heading: "ماذا نفعل بعد ذلك",
        paragraphs: ["نقرأ كل بلاغ. وإذا ثبتت صحته، نصحّح الصفحة أو نزيل المحتوى. وإذا نقصت معلومة، نطلبها منك."],
      },
      {
        id: "by-mistake",
        heading: "إذا أُزيل محتواك عن طريق الخطأ",
        paragraphs: ["اكتب إلينا ووضّح لماذا يجوز عرضه، مثلاً بموجب ترخيص أو إذن. وسنراجع الأمر من جديد."],
      },
      {
        id: "personal-details",
        heading: "بياناتك الشخصية",
        paragraphs: ["إذا كانت إحدى الصفحات تعرض شيئاً عنك، فسياسة الخصوصية لدينا توضّح ما يمكنك طلبه."],
      },
      {
        id: "false-reports",
        heading: "البلاغات الكاذبة",
        paragraphs: [
          "يُرجى الإبلاغ فقط عمّا تعتقد أنه صحيح. ومن يقدّم بلاغاً كاذباً عن علم قد يكون مسؤولاً عن الضرر الناتج عنه.",
        ],
      },
      {
        id: "contact",
        heading: "التواصل معنا",
        paragraphs: [`يمكن إرسال البلاغات إلى ${OP.companyAr}:`],
        bullets: contactBulletsAr,
      },
    ],
  },

  zh: {
    title: "版权与举报",
    updated: LEGAL_UPDATED,
    summary: `如果 ${OP.site} 上的内容未经许可使用了您的作品或照片，或者某个页面有误，请告诉我们位置和原因。情况属实的，我们会更正或撤下。`,
    sections: [
      {
        id: "ownership",
        heading: "内容归谁所有",
        paragraphs: [
          `${OP.site} 的名称、网站、软件、文字和设计归 ${OP.companyZh} 或授权给我们的权利人所有。未经同意，请勿复制。`,
          "项目的图片、效果图、户型图和宣传册归开发商或提供方所有，开发商的名称和标志是其自有商标。我们展示这些内容是为了介绍项目。卖家保留其上传照片的所有权，详见我们的《使用条款》。",
        ],
      },
      {
        id: "report",
        heading: "如何举报",
        paragraphs: [`请写信至 ${OP.emailZh}，并告诉我们：`],
        bullets: [
          "您的姓名和联系方式，或您所代表的人",
          "页面地址或截图",
          "问题所在：未经许可使用您的作品、未经您同意的房源、错误的价格或信息，或您的个人信息",
          "如果是您的作品，请附上原作链接或其他证明",
          "您所写内容属实，且您是权利人或有权代表权利人",
        ],
      },
      {
        id: "what-we-do",
        heading: "我们如何处理",
        paragraphs: ["我们会阅读每一份举报。情况属实的，我们会更正页面或撤下内容。如有缺少的信息，我们会向您询问。"],
      },
      {
        id: "by-mistake",
        heading: "如果您的内容被误撤",
        paragraphs: ["请写信给我们，说明为何可以展示，例如您持有许可或授权。我们会重新核查。"],
      },
      {
        id: "personal-details",
        heading: "您的个人信息",
        paragraphs: ["如果某个页面展示了与您有关的内容，我们的隐私政策说明了您可以提出哪些要求。"],
      },
      {
        id: "false-reports",
        heading: "虚假举报",
        paragraphs: ["请只举报您认为属实的情况。明知不实仍然举报的，可能需要对由此造成的损失负责。"],
      },
      {
        id: "contact",
        heading: "联系我们",
        paragraphs: [`举报可发送至 ${OP.companyZh}：`],
        bullets: contactBulletsZh,
      },
    ],
  },
};
