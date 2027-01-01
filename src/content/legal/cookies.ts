import { contactBulletsAr, contactBulletsEn, contactBulletsZh, iso, LEGAL_UPDATED, OP } from "./brand";
import type { LegalContent } from "./types";

// Cookie Policy. The three cookies are set in src/lib/auth.ts (od_session), src/i18n/actions.ts + src/proxy.ts
// (od_locale) and src/lib/google.ts (od_google), and the browser-storage sections list every localStorage,
// sessionStorage and cache key a visitor can get; update this text (and LEGAL_UPDATED) if any of them changes.

export const cookiePolicy: LegalContent = {
  en: {
    title: "Cookie Policy",
    updated: LEGAL_UPDATED,
    summary: `${OP.site} uses only three first-party cookies, all strictly necessary: one keeps you logged in, one remembers your language and one is set for a short time if you continue with Google. We use no analytics, advertising or third-party cookies.`,
    sections: [
      {
        id: "what-are-cookies",
        heading: "What cookies are",
        paragraphs: [
          "Cookies are small text files that a website stores in your browser so that it can recognise your device on later visits. They may be set by the site you are visiting (first-party cookies) or by other services embedded in it (third-party cookies), and they last either until you close your browser or for a set period.",
          "This Policy explains the cookies used on the Platform. It forms part of our Terms of Use and should be read together with our Privacy Policy.",
        ],
      },
      {
        id: "cookies-we-use",
        heading: "The cookies we use",
        paragraphs: [`${OP.site} sets only three first-party cookies, all necessary for the Platform to work as you expect:`],
        bullets: [
          "od_session: keeps you signed in after you log in. It holds a random token, of which we store only a hashed copy. Type: strictly necessary, first-party and httpOnly, so scripts on the page cannot read it. Duration: 30 days, or until you log out.",
          "od_locale: remembers whether you chose English, Arabic or Chinese. It holds only “en”, “ar” or “zh” and is set when you pick a language, log in or sign up (to the language of that page), or open one of our pages in Arabic or Chinese. Type: strictly necessary (preference), first-party. Duration: 1 year.",
          "od_google: set only if you choose “Continue with Google”, so that we recognise you when Google sends you back and can finish logging you in or creating your account. It holds, encrypted, one-time security codes and the page you came from, and then the name, email address and account identifier that Google gave us. Type: strictly necessary, first-party and httpOnly. Duration: up to 30 minutes, or until you are logged in.",
        ],
      },
      {
        id: "browser-storage",
        heading: "What your browser keeps besides cookies",
        paragraphs: [
          "The Platform also keeps a few items in your browser’s own storage. They are not cookies, and your browser does not send them to us with each page. You can clear them at any time in your browser settings.",
          "These stay only until you close the tab:",
        ],
        bullets: [
          "od_src: how this visit reached us (the campaign tags or partner’s referral code of the link you followed, the first page you opened and the website that linked to us). It is sent to us only if you send one of our forms.",
          "od_sid: a random identifier that groups the pages of one visit for our visit statistics, with a new one after 30 minutes of inactivity. It is sent with those statistics and with a form you send us.",
          "od_view_carry: when you change language, keeps the page from being counted twice.",
          "od-assistant: your conversation with FeliBot, our AI assistant, so that it stays on screen while you move between pages.",
          "od-engage and od-install-shown: how many pages you have opened and whether we have already offered to put the site on your home screen, so that we offer it at the right moment and only once per visit.",
          "od-deals-list: the list of deals you came from, with its filters, so that “Back to deals” returns to it.",
          "od_locale_reload: keeps a page from reloading more than once when its language changes.",
        ],
      },
      {
        id: "longer-storage",
        heading: "What stays after you close the tab",
        paragraphs: ["These stay in your browser until you clear them, unless we say otherwise:"],
        bullets: [
          "od-assistant-nudge: remembers that FeliBot has said hello once, so that it does not do so again.",
          "od-install: remembers that you installed the site on your home screen, or turned the offer down and when, so that we do not keep asking.",
          "od_sell_draft_v1: if you are logged in and start listing a Unit, what you have typed so far, but not your documents, photographs or phone number. It is removed when you submit the Listing, when you log out or after 30 days.",
          "od-offline: a copy of the page that says you are offline, kept by a small script (a service worker) so that the site can tell you when there is no connection. It keeps no other page and nothing you type.",
          "od_no_track and od_sid_forgot: used only on our own team’s browsers, to keep their visits out of our statistics.",
        ],
      },
      {
        id: "no-tracking",
        heading: "No analytics, advertising or third-party cookies",
        paragraphs: [
          "We do not use analytics, advertising, tracking or social-media cookies, and no third party sets cookies through our pages. Some photographs on the Platform are loaded directly from Unsplash’s servers; loading them does not set cookies on our pages, although Unsplash receives your IP address and browser details, as our Privacy Policy explains. If you choose “Continue with Google”, you go to Google’s own page, where Google uses its own cookies under its own policy.",
          "We do count visits, without cookies: with our own statistics and with Vercel Web Analytics, a service of our hosting provider. Our Privacy Policy says what they record.",
          "All of our cookies are needed to provide the service you ask for, which is why we show no cookie banner. If we ever introduce cookies that are not strictly necessary, we will update this Policy and ask for your consent before setting them.",
        ],
      },
      {
        id: "managing-cookies",
        heading: "Deleting or blocking cookies",
        paragraphs: [
          "You can view, delete and block cookies in your browser settings, usually under “Privacy” or “Site data”, and most browsers let you do this for individual sites.",
          "If you delete or block od_session, you will be logged out and will not be able to sign in, list a Unit, make Offers or use your dashboard until you allow it again. If you delete or block od_locale, each page opens in the language of its address (Arabic for addresses starting with /ar, Chinese for addresses starting with /zh, otherwise English), your dashboard in the language your browser prefers, and your choice of language will not be remembered. If you delete or block od_google, you will not be able to continue with Google; logging in with your email and password still works.",
        ],
      },
      {
        id: "changes",
        heading: "Changes to this Policy",
        paragraphs: [
          "We will update this Policy if the cookies we use change, and the “Last updated” date above shows when it was last revised. If we add a cookie that is not strictly necessary, we will tell you before it is used.",
        ],
      },
      {
        id: "contact",
        heading: "Contact us",
        paragraphs: [`Questions about cookies can be sent to ${OP.company}:`],
        bullets: contactBulletsEn,
      },
    ],
  },

  ar: {
    title: "سياسة ملفات تعريف الارتباط",
    updated: LEGAL_UPDATED,
    summary: `لا تستخدم منصة ${iso(OP.site)} سوى ثلاثة ملفات تعريف ارتباط من الطرف الأول، وكلها ضرورية تماماً: أحدها يُبقيك مسجّلاً الدخول، والثاني يتذكّر لغتك، والثالث يُضبط لمدة قصيرة إذا تابعت باستخدام ${iso("Google")}. ولا نستخدم أي ملفات تعريف ارتباط للتحليلات أو الإعلانات أو تابعة لأطراف أخرى.`,
    sections: [
      {
        id: "what-are-cookies",
        heading: "ما ملفات تعريف الارتباط؟",
        paragraphs: [
          "ملفات تعريف الارتباط ملفات نصية صغيرة يخزّنها الموقع الإلكتروني في متصفحك ليتعرّف على جهازك في الزيارات اللاحقة. وقد يضعها الموقع الذي تزوره (ملفات الطرف الأول) أو خدمات أخرى مدمجة فيه (ملفات الطرف الثالث)، وتبقى إما حتى إغلاق المتصفح وإما لمدة محددة.",
          "توضّح هذه السياسة ملفات تعريف الارتباط المستخدمة على المنصة، وهي جزء من شروط الاستخدام وينبغي قراءتها مع سياسة الخصوصية.",
        ],
      },
      {
        id: "cookies-we-use",
        heading: "ملفات تعريف الارتباط التي نستخدمها",
        paragraphs: [`لا تضع منصة ${iso(OP.site)} سوى ثلاثة ملفات تعريف ارتباط من الطرف الأول، وكلها لازمة لعمل المنصة على النحو الذي تتوقعه:`],
        bullets: [
          `${iso("od_session")}: يُبقيك مسجّلاً الدخول بعد تسجيلك، ويحمل رمزاً عشوائياً لا نحتفظ منه إلا بنسخة مجزّأة. النوع: ضروري تماماً، من الطرف الأول، ومن نوع ${iso("httpOnly")} فلا يمكن للنصوص البرمجية في الصفحة قراءته. المدة: 30 يوماً، أو حتى تسجيل الخروج.`,
          `${iso("od_locale")}: يتذكّر اختيارك للغة العربية أو الإنجليزية أو الصينية، ولا يحمل سوى القيمة «${iso("ar")}» أو «${iso("en")}» أو «${iso("zh")}»، ويُضبط عند اختيارك اللغة، أو عند تسجيل الدخول أو إنشاء حساب (على لغة تلك الصفحة)، أو عند فتح إحدى صفحاتنا باللغة العربية أو الصينية. النوع: ضروري تماماً (للتفضيلات)، من الطرف الأول. المدة: سنة واحدة.`,
          `${iso("od_google")}: يُضبط فقط إذا اخترت «المتابعة باستخدام ${iso("Google")}»، لنتعرّف عليك عندما تعيدك ${iso("Google")} إلينا ونُكمل تسجيل دخولك أو إنشاء حسابك. ويحمل، بصيغة مشفّرة، رموز أمان تُستخدم مرة واحدة والصفحة التي جئت منها، ثم الاسم وعنوان البريد الإلكتروني ومعرّف الحساب التي زوّدتنا بها ${iso("Google")}. النوع: ضروري تماماً، من الطرف الأول، ومن نوع ${iso("httpOnly")}. المدة: 30 دقيقة كحد أقصى، أو حتى تسجيل دخولك.`,
        ],
      },
      {
        id: "browser-storage",
        heading: "ما يحتفظ به متصفحك إلى جانب ملفات تعريف الارتباط",
        paragraphs: [
          "تحتفظ المنصة أيضاً ببضعة عناصر في مساحة التخزين الخاصة بمتصفحك. وهي ليست ملفات تعريف ارتباط، ولا يرسلها متصفحك إلينا مع كل صفحة. ويمكنك مسحها في أي وقت من إعدادات متصفحك.",
          "تبقى العناصر التالية فقط حتى تغلق علامة التبويب:",
        ],
        bullets: [
          `${iso("od_src")}: كيف وصلت هذه الزيارة إلينا (وسوم الحملة أو رمز إحالة الشريك في الرابط الذي اتبعته، وأول صفحة فتحتها، والموقع الذي أحالك إلينا). ولا يُرسَل إلينا إلا إذا أرسلت أحد نماذجنا.`,
          `${iso("od_sid")}: معرّف عشوائي يجمع صفحات الزيارة الواحدة لأغراض إحصاءات الزيارات لدينا، ويُنشأ معرّف جديد بعد 30 دقيقة من عدم النشاط. ويُرسَل مع تلك الإحصاءات ومع أي نموذج ترسله إلينا.`,
          `${iso("od_view_carry")}: يمنع احتساب الصفحة مرتين عند تغيير اللغة.`,
          `${iso("od-assistant")}: محادثتك مع ${iso("FeliBot")}، مساعدنا الذكي، لتبقى على الشاشة أثناء تنقّلك بين الصفحات.`,
          `${iso("od-engage")} و${iso("od-install-shown")}: عدد الصفحات التي فتحتها وما إذا كنا قد عرضنا عليك إضافة الموقع إلى شاشتك الرئيسية، لنعرض ذلك في الوقت المناسب ومرة واحدة فقط في كل زيارة.`,
          `${iso("od-deals-list")}: قائمة الصفقات التي جئت منها مع عوامل التصفية، ليعيدك رابط العودة إلى الصفقات إليها.`,
          `${iso("od_locale_reload")}: يمنع إعادة تحميل الصفحة أكثر من مرة عند تغيّر لغتها.`,
        ],
      },
      {
        id: "longer-storage",
        heading: "ما يبقى بعد إغلاق علامة التبويب",
        paragraphs: ["تبقى العناصر التالية في متصفحك حتى تمسحها، ما لم نذكر خلاف ذلك:"],
        bullets: [
          `${iso("od-assistant-nudge")}: يتذكّر أن ${iso("FeliBot")} رحّب بك مرة، فلا يكرّر ذلك.`,
          `${iso("od-install")}: يتذكّر أنك أضفت الموقع إلى شاشتك الرئيسية، أو أنك رفضت ذلك ومتى، كي لا نكرّر السؤال.`,
          `${iso("od_sell_draft_v1")}: إذا كنت مسجّلاً الدخول وبدأت إدراج وحدة، ما كتبته حتى الآن، دون مستنداتك أو صورك أو رقم هاتفك. ويُحذف عند إرسال الإعلان، أو عند تسجيل الخروج، أو بعد 30 يوماً.`,
          `${iso("od-offline")}: نسخة من الصفحة التي تخبرك بأنك غير متصل بالإنترنت، يحتفظ بها برنامج صغير (${iso("service worker")}) ليتمكن الموقع من إخبارك بانقطاع الاتصال. ولا يحتفظ بأي صفحة أخرى ولا بأي شيء تكتبه.`,
          `${iso("od_no_track")} و${iso("od_sid_forgot")}: يُستخدمان فقط في متصفحات فريقنا، لإبقاء زيارات الفريق خارج إحصاءاتنا.`,
        ],
      },
      {
        id: "no-tracking",
        heading: "لا ملفات للتحليلات أو الإعلانات أو لأطراف أخرى",
        paragraphs: [
          `لا نستخدم ملفات تعريف ارتباط للتحليلات أو الإعلانات أو التتبع أو وسائل التواصل الاجتماعي، ولا يضع أي طرف آخر ملفات تعريف ارتباط عبر صفحاتنا. وتُحمَّل بعض الصور على المنصة مباشرةً من خوادم ${iso("Unsplash")}، ولا يؤدي تحميلها إلى وضع أي ملفات تعريف ارتباط على صفحاتنا، وإن كانت ${iso("Unsplash")} تتلقى عنوان IP الخاص بك وبيانات متصفحك على النحو المبيّن في سياسة الخصوصية. وإذا اخترت «المتابعة باستخدام ${iso("Google")}»، فستنتقل إلى صفحة ${iso("Google")} نفسها، التي تستخدم ملفات تعريف الارتباط الخاصة بها وفق سياستها.`,
          `نحتسب الزيارات دون ملفات تعريف ارتباط: بإحصاءاتنا الخاصة وبخدمة ${iso("Vercel Web Analytics")} التي يقدّمها مزوّد الاستضافة لدينا. وتوضّح سياسة الخصوصية ما تسجّله.`,
          "جميع ملفاتنا لازمة لتقديم الخدمة التي تطلبها، ولهذا لا نعرض شريط موافقة على ملفات تعريف الارتباط. وإذا استخدمنا مستقبلاً أي ملفات تعريف ارتباط غير ضرورية، فسنحدّث هذه السياسة ونطلب موافقتك قبل وضعها.",
        ],
      },
      {
        id: "managing-cookies",
        heading: "حذف ملفات تعريف الارتباط أو حظرها",
        paragraphs: [
          "يمكنك عرض ملفات تعريف الارتباط وحذفها وحظرها من إعدادات متصفحك، وعادةً ما تجدها ضمن «الخصوصية» أو «بيانات المواقع»، وتتيح معظم المتصفحات ذلك لكل موقع على حدة.",
          `إذا حذفت الملف ${iso("od_session")} أو حظرته، فسيُسجَّل خروجك ولن تتمكن من تسجيل الدخول أو إدراج وحدة أو تقديم العروض أو استخدام لوحة التحكم حتى تسمح به مجدداً. وإذا حذفت الملف ${iso("od_locale")} أو حظرته، فستُفتح كل صفحة بلغة عنوانها (العربية للعناوين التي تبدأ بـ ${iso("/ar")}، والصينية للعناوين التي تبدأ بـ ${iso("/zh")}، والإنجليزية لغيرها)، وتُعرض لوحة التحكم باللغة التي يفضّلها متصفحك، ولن يُحفظ اختيارك للغة. وإذا حذفت الملف ${iso("od_google")} أو حظرته، فلن تتمكن من المتابعة باستخدام ${iso("Google")}، ويبقى تسجيل الدخول بالبريد الإلكتروني وكلمة المرور متاحاً.`,
        ],
      },
      {
        id: "changes",
        heading: "التعديلات على هذه السياسة",
        paragraphs: [
          "سنحدّث هذه السياسة إذا تغيّرت ملفات تعريف الارتباط التي نستخدمها، ويبيّن تاريخ «آخر تحديث» أعلاه موعد آخر مراجعة لها. وإذا أضفنا ملفاً غير ضروري، فسنُعلمك بذلك قبل استخدامه.",
        ],
      },
      {
        id: "contact",
        heading: "التواصل معنا",
        paragraphs: [`لأي استفسار بشأن ملفات تعريف الارتباط، يُرجى التواصل مع ${OP.companyAr}:`],
        bullets: contactBulletsAr,
      },
    ],
  },

  zh: {
    title: "Cookie 政策",
    updated: LEGAL_UPDATED,
    summary: `${OP.site} 仅使用三个第一方 Cookie，且均为严格必要：一个用于保持您的登录状态，一个用于记住您的语言，还有一个仅在您使用 Google 账号继续时短暂设置。我们不使用任何分析、广告或第三方Cookie。本中文译本仅供参考，如有歧义，以英文版本为准。`,
    sections: [
      {
        id: "what-are-cookies",
        heading: "什么是 Cookie",
        paragraphs: [
          "Cookie 是网站存储在您浏览器中的小型文本文件，用于在您日后访问时识别您的设备。Cookie 可以由您正在访问的网站设置（第一方 Cookie），也可以由嵌入该网站的其他服务设置（第三方 Cookie）；其有效期或者截至您关闭浏览器为止，或者为一段设定的期限。",
          "本政策说明本平台所使用的 Cookie。本政策构成我们《使用条款》的一部分，应与我们的《隐私政策》一并阅读。",
        ],
      },
      {
        id: "cookies-we-use",
        heading: "我们使用的 Cookie",
        paragraphs: [`${OP.site} 仅设置三个第一方 Cookie，三者均为本平台按您所预期的方式运行所必需：`],
        bullets: [
          "od_session：在您登录后保持您的登录状态。它保存一个随机令牌，我们仅存储该令牌的哈希副本。类型：严格必要、第一方且为 httpOnly，因此页面上的脚本无法读取。有效期：30 天，或直至您退出登录。",
          "od_locale：记住您选择的是英文、阿拉伯文还是中文。它仅保存“en”、“ar”或“zh”，并在您选择语言、登录或注册（设为该页面的语言）或以阿拉伯文或中文打开我们的任一页面时设置。类型：严格必要（偏好设置）、第一方。有效期：1 年。",
          "od_google：仅在您选择“使用 Google 账号继续”时设置，以便在 Google 将您带回时识别您，并完成登录或账户创建。它以加密形式保存一次性安全代码和您来自的页面，随后保存 Google 提供给我们的姓名、电子邮箱地址和账号标识符。类型：严格必要、第一方且为 httpOnly。有效期：最长 30 分钟，或直至您登录。",
        ],
      },
      {
        id: "browser-storage",
        heading: "除 Cookie 外浏览器保存的内容",
        paragraphs: [
          "本平台还会在您浏览器自身的存储中保存少量内容。它们不是 Cookie，您的浏览器不会随每个页面将其发送给我们。您可以随时在浏览器设置中清除这些内容。",
          "以下内容仅保留到您关闭标签页为止：",
        ],
        bullets: [
          "od_src：本次访问是如何到达我们的（您所点击链接中的推广活动标签或合作伙伴推荐码、您打开的第一个页面以及来源网站）。仅当您提交我们的任一表单时才会发送给我们。",
          "od_sid：一个随机标识符，用于在我们的访问统计中归集同一次访问的页面，30 分钟无活动后会生成新的标识符。它会随这些统计数据以及您提交的表单一并发送。",
          "od_view_carry：在您切换语言时，避免同一页面被重复统计。",
          "od-assistant：您与我们的 AI 助手 FeliBot 的对话，以便您在页面之间切换时对话仍保留在屏幕上。",
          "od-engage 和 od-install-shown：您打开过多少个页面，以及我们是否已提示过您将本网站添加到主屏幕，以便我们在合适的时机提示，且每次访问仅提示一次。",
          "od-deals-list：您来自的房源列表及其筛选条件，以便“返回房源列表”链接带您回到该列表。",
          "od_locale_reload：在页面语言变化时，避免页面重复加载。",
        ],
      },
      {
        id: "longer-storage",
        heading: "关闭标签页后仍保留的内容",
        paragraphs: ["除另有说明外，以下内容会保留在您的浏览器中，直至您将其清除："],
        bullets: [
          "od-assistant-nudge：记住 FeliBot 已向您打过一次招呼，不再重复。",
          "od-install：记住您已将本网站安装到主屏幕，或您已拒绝该提示及拒绝的时间，以免我们反复询问。",
          "od_sell_draft_v1：如果您已登录并开始挂牌单元，此项保存您目前已输入的内容，但不包括您的文件、照片或电话号码。在您提交房源、退出登录或满 30 天后，该内容会被删除。",
          "od-offline：一份提示您处于离线状态的页面副本，由一个小型脚本（service worker）保存，以便网站在没有网络连接时告知您。它不保存任何其他页面，也不保存您输入的任何内容。",
          "od_no_track 和 od_sid_forgot：仅用于我们团队自己的浏览器，将团队的访问排除在我们的统计之外。",
        ],
      },
      {
        id: "no-tracking",
        heading: "不使用分析、广告或第三方 Cookie",
        paragraphs: [
          "我们不使用分析、广告、跟踪或社交媒体 Cookie，也没有任何第三方通过我们的页面设置 Cookie。本平台上的部分照片直接从 Unsplash 的服务器加载；加载这些照片不会在我们的页面上设置 Cookie，但 Unsplash 会收到您的 IP 地址和浏览器信息，详见我们的《隐私政策》。如果您选择“使用 Google 账号继续”，您将前往 Google 自己的页面，Google 会在该页面根据其自身政策使用其 Cookie。",
          "我们确实会统计访问，但不使用 Cookie：通过我们自己的统计以及我们的托管服务商提供的 Vercel Web Analytics。我们的《隐私政策》说明了它们记录的内容。",
          "我们的这三个 Cookie 均为提供您所请求的服务所必需，因此我们不显示 Cookie 横幅。如果我们今后引入并非严格必要的 Cookie，我们将更新本政策，并在设置之前征得您的同意。",
        ],
      },
      {
        id: "managing-cookies",
        heading: "删除或阻止 Cookie",
        paragraphs: [
          "您可以在浏览器设置中查看、删除和阻止 Cookie，相关选项通常位于“隐私”或“网站数据”之下，并且大多数浏览器允许您针对单个网站进行此类设置。",
          "如果您删除或阻止 od_session，您将被退出登录，并且在您重新允许该 Cookie 之前，将无法登录、发布房源、提出报价或使用“我的账户”。如果您删除或阻止 od_locale，每个页面将以其网址对应的语言打开（以 /ar 开头的网址为阿拉伯文，以 /zh 开头的网址为中文，其他为英文），“我的账户”将以您浏览器偏好的语言显示，并且您的语言选择不会被记住。如果您删除或阻止 od_google，您将无法使用 Google 账号继续；使用邮箱和密码登录不受影响。",
        ],
      },
      {
        id: "changes",
        heading: "本政策的变更",
        paragraphs: [
          "如果我们使用的 Cookie 发生变化，我们将更新本政策；上方的“最后更新”日期显示本政策最近一次修订的时间。如果我们新增并非严格必要的 Cookie，我们将在使用之前告知您。",
        ],
      },
      {
        id: "contact",
        heading: "联系我们",
        paragraphs: [`有关 Cookie 的问题，请联系 ${OP.companyZh}：`],
        bullets: contactBulletsZh,
      },
    ],
  },
};
