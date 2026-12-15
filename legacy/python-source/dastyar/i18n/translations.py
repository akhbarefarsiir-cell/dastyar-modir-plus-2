"""Minimal, dependency-free i18n layer (section: user-requested language
switch). No gettext/.po tooling — just a flat `key -> {lang: text}` table
and a `t()` lookup, which is enough for a Bot UI where every string is
already centrally defined in Python.

Coverage: the full navigational spine (main menu, onboarding, force
subscription, subscription/plans/payments, settings incl. the language
switch itself) is translated for all three languages. Deep, low-traffic
prompts inside multi-step wizards (Telegram->Rubika activation, mandatory
membership CRUD, platform-admin screens) are Persian-only for now — `t()`
falls back to Persian for any key missing a translation, so nothing ever
renders blank; extending coverage later is just adding rows to this table.
"""

SUPPORTED_LANGUAGES = ["fa", "ar", "en"]

LANGUAGE_NAMES = {"fa": "فارسی", "ar": "العربية", "en": "English"}

DEFAULT_LANGUAGE = "fa"

TRANSLATIONS: dict[str, dict[str, str]] = {
    # --- common ---
    "common.back": {"fa": "⬅️ بازگشت", "ar": "⬅️ رجوع", "en": "⬅️ Back"},
    "common.confirm": {"fa": "✅ تأیید", "ar": "✅ تأكيد", "en": "✅ Confirm"},
    "common.cancel": {"fa": "❌ لغو", "ar": "❌ إلغاء", "en": "❌ Cancel"},
    "common.done": {"fa": "انجام شد ✅", "ar": "تم ✅", "en": "Done ✅"},
    "common.not_found": {"fa": "یافت نشد", "ar": "غير موجود", "en": "Not found"},
    "common.active": {"fa": "فعال", "ar": "مفعّل", "en": "Active"},
    "common.inactive": {"fa": "غیرفعال", "ar": "غير مفعّل", "en": "Inactive"},
    "common.suspended": {"fa": "معلق", "ar": "معلّق", "en": "Suspended"},
    "common.currency_toman": {"fa": "تومان", "ar": "تومان", "en": "Toman"},

    # --- main menu ---
    "menu.title": {"fa": "منوی اصلی:", "ar": "القائمة الرئيسية:", "en": "Main menu:"},
    "menu.channels": {"fa": "📢 مدیریت کانال‌ها", "ar": "📢 إدارة القنوات", "en": "📢 Manage channels"},
    "menu.formatting_rules": {"fa": "🧹 پاکسازی و قالب‌بندی کپشن", "ar": "🧹 تنظيف وتنسيق النص", "en": "🧹 Caption cleanup & formatting"},
    "menu.watermark": {"fa": "🖼 واترمارک/لوگو", "ar": "🖼 العلامة المائية/الشعار", "en": "🖼 Watermark/logo"},
    "menu.queue": {"fa": "📋 صف انتشار", "ar": "📋 قائمة الانتظار", "en": "📋 Publish queue"},
    "menu.reports": {"fa": "📊 گزارش‌ها", "ar": "📊 التقارير", "en": "📊 Reports"},
    "menu.admins": {"fa": "👥 ادمین‌های ربات", "ar": "👥 مشرفو البوت", "en": "👥 Bot admins"},
    "menu.subscription": {"fa": "💳 اشتراک", "ar": "💳 الاشتراك", "en": "💳 Subscription"},
    "menu.settings": {"fa": "⚙️ تنظیمات", "ar": "⚙️ الإعدادات", "en": "⚙️ Settings"},
    "menu.internal_messengers": {"fa": "🔄 پیام‌رسان‌های داخلی", "ar": "🔄 المراسلون الداخليون", "en": "🔄 Internal messengers"},
    "menu.language": {"fa": "🌐 زبان", "ar": "🌐 اللغة", "en": "🌐 Language"},
    "menu.support": {"fa": "🆘 پشتیبانی", "ar": "🆘 الدعم", "en": "🆘 Support"},
    "menu.channel": {"fa": "📢 کانال ربات", "ar": "📢 قناة البوت", "en": "📢 Bot channel"},
    "menu.help": {"fa": "📖 آموزش کار با ربات", "ar": "📖 دليل استخدام البوت", "en": "📖 How to use the bot"},
    "menu.platform_admin_hint": {
        "fa": "🛡 شما به‌عنوان مدیر پلتفرم شناسایی شدید.",
        "ar": "🛡 تم التعرف عليك كمسؤول عن المنصة.",
        "en": "🛡 You've been recognized as a Platform Admin.",
    },
    "menu.platform_admin_button": {"fa": "🛡 ورود به پنل مدیریت پلتفرم", "ar": "🛡 الدخول إلى لوحة إدارة المنصة", "en": "🛡 Open Platform Admin panel"},

    # --- pre-subscription menu (shown before the workspace has an active subscription) ---
    "menu.pre_guide": {"fa": "📘 آموزش راه‌اندازی ربات", "ar": "📘 دليل تفعيل البوت", "en": "📘 Setup guide"},
    "menu.pre_intro": {"fa": "🤖 معرفی ربات", "ar": "🤖 عن البوت", "en": "🤖 About the bot"},
    "menu.pre_trial": {"fa": "🎁 اشتراک تستی ۳ روزه - رایگان", "ar": "🎁 اشتراك تجريبي ۳ أيام - مجاني", "en": "🎁 3-day free trial"},
    "menu.pre_purchase": {"fa": "💳 خرید اشتراک", "ar": "💳 شراء اشتراك", "en": "💳 Buy a subscription"},

    # --- post-subscription main panel ---
    "menu.post_credit_status": {"fa": "💳 وضعیت اعتبار", "ar": "💳 حالة الرصيد", "en": "💳 Subscription status"},
    "menu.default_channels": {"fa": "📌 کانال‌های پیش‌فرض", "ar": "📌 القنوات الافتراضية", "en": "📌 Default channels"},
    "defaultch.title": {
        "fa": "محتوایی که مستقیم برای ربات بفرستید یا فوروارد کنید، فقط در کانال‌های ✅ زیر منتشر می‌شود — با زدن روی هرکدام آن را روشن/خاموش کنید:",
        "ar": "المحتوى الذي ترسله أو تعيد توجيهه إلى البوت يُنشر فقط في القنوات ✅ أدناه:",
        "en": "Content you send or forward straight to the bot publishes only to the ✅ channels below — tap one to toggle it:",
    },
    "defaultch.no_channels": {
        "fa": "هنوز هیچ کانالی اضافه نکرده‌اید — اول از «📢 مدیریت کانال‌ها» یک کانال اضافه کنید.",
        "ar": "لم تضف أي قناة بعد.",
        "en": "You haven't added any channel yet — add one from “📢 Channel management” first.",
    },
    "support.contact_button": {"fa": "💬 چت با پشتیبانی", "ar": "💬 الدردشة مع الدعم", "en": "💬 Chat with support"},
    "support.prompt": {"fa": "برای ارتباط با پشتیبانی کلیک کنید:", "ar": "اضغط للتواصل مع الدعم:", "en": "Tap to contact support:"},
    "channel.contact_button": {"fa": "📢 عضویت در کانال", "ar": "📢 الانضمام إلى القناة", "en": "📢 Join the channel"},
    "channel.prompt": {"fa": "برای عضویت در کانال اطلاع‌رسانی ربات کلیک کنید:", "ar": "اضغط للانضمام إلى قناة إشعارات البوت:", "en": "Tap to join the bot's announcement channel:"},
    "support.not_configured": {"fa": "راه ارتباط با پشتیبانی هنوز توسط مدیر ربات تنظیم نشده است.", "ar": "لم يقم مدير البوت بإعداد وسيلة التواصل مع الدعم بعد.", "en": "The bot's operator hasn't set up a support contact yet."},
    "channel.not_configured": {"fa": "کانال اطلاع‌رسانی ربات هنوز توسط مدیر ربات تنظیم نشده است.", "ar": "لم يقم مدير البوت بإعداد قناة الإشعارات بعد.", "en": "The bot's operator hasn't set up an announcement channel yet."},

    # --- onboarding / workspace ---
    "start.welcome_no_workspace": {
        "fa": "به دستیار مدیر خوش آمدید 👋\nبرای شروع، یک نام برای فضای کاری خودتان ارسال کنید:",
        "ar": "أهلاً بك في دستیار مدیر 👋\nللبدء، أرسل اسمًا لمساحة العمل (Workspace) الخاصة بك:",
        "en": "Welcome to Dastyar Platform 👋\nTo get started, send a name for your Workspace:",
    },
    "start.pick_workspace": {
        "fa": "یکی از فضاهای کاری خود را انتخاب کنید:",
        "ar": "اختر إحدى مساحات العمل الخاصة بك:",
        "en": "Pick one of your Workspaces:",
    },
    "start.new_workspace_button": {"fa": "➕ فضای کاری جدید", "ar": "➕ مساحة عمل جديدة", "en": "➕ New Workspace"},
    "start.new_workspace_prompt": {
        "fa": "نام فضای کاری جدید را ارسال کنید:",
        "ar": "أرسل اسم مساحة العمل الجديدة:",
        "en": "Send a name for the new Workspace:",
    },
    "start.workspace_created": {
        "fa": "فضای کاری «{name}» ساخته شد ✅",
        "ar": "تم إنشاء مساحة العمل «{name}» ✅",
        "en": "Workspace “{name}” created ✅",
    },

    # --- force subscription ---
    "fsub.default_message": {
        "fa": "برای ادامه، ابتدا در موارد زیر عضو شوید:",
        "ar": "للمتابعة، يرجى أولاً الانضمام إلى ما يلي:",
        "en": "To continue, please join the following first:",
    },
    "fsub.join_button": {"fa": "عضویت در {title}", "ar": "الانضمام إلى {title}", "en": "Join {title}"},
    "fsub.check_button": {"fa": "✅ عضو شدم", "ar": "✅ انضممت", "en": "✅ I joined"},
    "fsub.verified": {"fa": "✅ عضویت شما تأیید شد.", "ar": "✅ تم التحقق من عضويتك.", "en": "✅ Your membership is verified."},
    "fsub.still_pending": {
        "fa": "❌ شما هنوز در همه کانال‌ها/گروه‌ها عضو نشده‌اید.",
        "ar": "❌ لم تنضم بعد إلى كل القنوات/المجموعات.",
        "en": "❌ You haven't joined all the required channels/groups yet.",
    },

    # --- onboarding guide / intro (pre-subscription) ---
    "onboarding.guide_title": {"fa": "📘 آموزش راه‌اندازی ربات", "ar": "📘 دليل تفعيل البوت", "en": "📘 Setup guide"},
    "onboarding.guide_body": {
        "fa": (
            "برای شروع کار با ربات باید یک اشتراک فعال داشته باشید. سه راه دارید:\n\n"
            "🎁 <b>اشتراک تستی ۳ روزه - رایگان</b> — با یک کلیک از منو، بدون نیاز به تأیید کسی، فوراً فعال می‌شود "
            "(فقط یک‌بار برای هر فضای کاری قابل استفاده است).\n\n"
            "💳 <b>خرید اشتراک</b> — از منو یکی از پلن‌های تعیین‌شده را انتخاب و طبق روش پرداخت موجود "
            "(درگاه/کارت‌به‌کارت/درخواست دستی) اقدام کنید؛ بعد از تأیید، اشتراک فعال می‌شود.\n\n"
            "🤝 <b>هماهنگی با مدیر</b> — اگر می‌خواهید مدت یا شرایط خاصی داشته باشید، از همان منوی خرید اشتراک "
            "گزینه «هماهنگی با مدیر» را بزنید، جزئیات را بنویسید و منتظر تأیید مدیر پلتفرم بمانید.\n\n"
            "به‌محض فعال شدن اشتراک (رایگان یا خریداری‌شده)، مستقیماً وارد پنل اصلی ربات می‌شوید."
        ),
        "ar": (
            "لبدء استخدام البوت يجب أن يكون لديك اشتراك مفعّل. لديك ثلاث طرق:\n\n"
            "🎁 اشتراك تجريبي ۳ أيام مجاني — يُفعّل فورًا بضغطة واحدة من القائمة.\n\n"
            "💳 شراء اشتراك — اختر إحدى الخطط من القائمة وادفع عبر إحدى الطرق المتاحة.\n\n"
            "🤝 التنسيق مع المدير — لشروط خاصة، اختر «التنسيق مع المدير» من قائمة الشراء."
        ),
        "en": (
            "To start using the bot you need an active subscription. Three ways:\n\n"
            "🎁 3-day free trial — activates instantly with one tap from the menu (once per workspace).\n\n"
            "💳 Buy a subscription — pick a plan from the menu and pay via an available method.\n\n"
            "🤝 Coordinate with the admin — for custom terms, pick “Coordinate with admin” from the purchase menu."
        ),
    },
    "onboarding.intro_title": {"fa": "🤖 معرفی ربات", "ar": "🤖 عن البوت", "en": "🤖 About the bot"},
    "onboarding.intro_body": {
        "fa": "دستیار مدیر چه کاری برایتان انجام می‌دهد؟ یکی از موضوعات زیر را انتخاب کنید:",
        "ar": "ماذا يقدم لك دستیار مدیر؟ اختر أحد المواضيع:",
        "en": "What can Dastyar Platform do for you? Pick a topic:",
    },
    "onboarding.intro_channels_title": {"fa": "📢 مدیریت کانال‌های تلگرام", "ar": "📢 إدارة قنوات تيليجرام", "en": "📢 Telegram channel management"},
    "onboarding.intro_channels_body": {
        "fa": (
            "کانال‌های تلگرامی خودتان را به ربات معرفی می‌کنید (کافی است ربات را در آن‌ها ادمین کنید) و از آن پس "
            "هر کدام تنظیمات مستقل خودشان را دارند: امضا/قالب محتوا، واترمارک/لوگو، پاکسازی و قالب‌بندی متن، "
            "اتصال به پیام‌رسان‌های داخلی (روبیکا) و نحوه‌ی صف انتشار."
        ),
        "ar": "أضف قنواتك إلى البوت وامنحه صلاحية الأدمن — بعدها لكل قناة إعداداتها الخاصة.",
        "en": "Add your Telegram channels to the bot (make it an admin there) — from then on each has its own independent settings.",
    },
    "onboarding.intro_publish_title": {"fa": "📤 انتشار محتوا", "ar": "📤 نشر المحتوى", "en": "📤 Publishing content"},
    "onboarding.intro_publish_body": {
        "fa": (
            "کافی است محتوای خود (متن، عکس، ویدیو یا فایل) را مستقیم برای ربات بفرستید یا از یک کانال دیگر "
            "فوروارد کنید — ربات با توجه به تنظیمات کانال مقصد (امضا، واترمارک، پاکسازی متن) و حالت صف انتشار "
            "تعیین‌شده (فوری/زمان‌دار/دوره‌ای/پیش‌نویس) خودش کار انتشار را انجام می‌دهد."
        ),
        "ar": "فقط أرسل أو أعد توجيه المحتوى إلى البوت — سيقوم بالباقي وفق إعدادات القناة.",
        "en": "Just send or forward content to the bot — it publishes it using the destination channel's own settings.",
    },
    "onboarding.intro_instagram_title": {"fa": "🎴 تولید محتوای تصویری", "ar": "🎴 إنشاء محتوى مرئي", "en": "🎴 Generate image content"},
    "onboarding.intro_instagram_body": {
        "fa": (
            "برای هر کانال می‌توانید مستقیم توی ربات تصویر بسازید: استوری تک‌خبر، استوری پنج‌خبر، کاور ویدیو "
            "(ریلز)، پست تک‌اسلایدی یا پست چنداسلایدی — با پس‌زمینه‌ی نمونه‌ی پیش‌فرض یا تصویر دلخواه خودتان. "
            "پیش از ارسال نهایی همیشه یک پیش‌نمایش می‌بینید و می‌توانید کپشن تعیین کنید، آن را فقط به‌عنوان "
            "پیش‌نویس نگه دارید (تا ۲۴ ساعت قابل ویرایش)، یا دوباره ویرایشش کنید."
        ),
        "ar": "أنشئ صورًا لكل قناة مباشرة من داخل البوت: قصة، غلاف فيديو، أو منشور — مع معاينة قبل الإرسال.",
        "en": "Generate images for any channel right inside the bot: a story, a video cover, or a post — with a preview before you send.",
    },
    "onboarding.intro_rubika_title": {"fa": "🔄 اتصال به روبیکا", "ar": "🔄 الربط مع روبيكا", "en": "🔄 Connect to Rubika"},
    "onboarding.intro_rubika_body": {
        "fa": "هر کانال تلگرامی را می‌توانید به یک مقصد در پیام‌رسان روبیکا وصل کنید تا محتوای منتشرشده آنجا هم بازپخش شود.",
        "ar": "يمكنك ربط كل قناة تيليجرام بوجهة في روبيكا لإعادة نشر المحتوى هناك أيضًا.",
        "en": "Link any Telegram channel to a Rubika destination so published content is relayed there too.",
    },

    # --- channels ---
    "channels.list_title": {"fa": "📢 کانال‌های شما:", "ar": "📢 قنواتك:", "en": "📢 Your channels:"},
    "channels.list_hint": {
        "fa": "برای ورود به تنظیمات و مدیریت کانال بر روی آن کلیک کنید.",
        "ar": "للدخول إلى الإعدادات وإدارة القناة، اضغط عليها.",
        "en": "To open settings and manage a channel, tap on it.",
    },
    "channels.add_button": {"fa": "➕ افزودن کانال", "ar": "➕ إضافة قناة", "en": "➕ Add channel"},
    "channels.ask_name": {"fa": "نام نمایشی کانال را ارسال کنید:", "ar": "أرسل الاسم المعروض للقناة:", "en": "Send a display name for the channel:"},
    "channels.ask_chat_id": {
        "fa": "شناسه (chat_id) یا یوزرنیم کانال تلگرام را ارسال کنید (ربات باید در آن ادمین باشد):",
        "ar": "أرسل معرف (chat_id) أو اسم مستخدم قناة تيليجرام (يجب أن يكون البوت مشرفًا فيها):",
        "en": "Send the Telegram channel's chat_id or username (the bot must be an admin there):",
    },
    "channels.added": {"fa": "کانال «{name}» اضافه شد ✅", "ar": "تمت إضافة القناة «{name}» ✅", "en": "Channel “{name}” added ✅"},
    "channels.bot_not_admin": {
        "fa": "❌ ربات در این کانال ادمین نیست (یا شناسه/یوزرنیم اشتباه است). ابتدا ربات را در تنظیمات کانال به‌عنوان ادمین اضافه کنید، سپس دوباره شناسه/یوزرنیم کانال را ارسال کنید.",
        "ar": "❌ البوت ليس مشرفًا في هذه القناة (أو المعرف/اسم المستخدم خاطئ). أضف البوت كمشرف في إعدادات القناة أولاً، ثم أرسل معرف/اسم مستخدم القناة مرة أخرى.",
        "en": "❌ The bot isn't an admin in that channel (or the id/username is wrong). Add the bot as an admin in the channel's settings first, then send the channel's id/username again.",
    },
    "channels.removed": {"fa": "حذف شد", "ar": "تم الحذف", "en": "Removed"},
    "channels.remove_button": {"fa": "🗑 حذف کانال", "ar": "🗑 حذف القناة", "en": "🗑 Remove channel"},
    "channels.need_subscription": {
        "fa": "🔒 مدیریت کانال‌ها بخشی از امکانات پولی است — ابتدا از منوی «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 إدارة القنوات ميزة مدفوعة — فعّل خطة أولاً من قائمة «💳 الاشتراك».",
        "en": "🔒 Channel management is a paid feature — activate a plan first from “💳 Subscription”.",
    },

    # --- per-channel settings menu ---
    "chsettings.signature_button": {"fa": "✍️ امضا و قالب محتوا", "ar": "✍️ التوقيع وقالب المحتوى", "en": "✍️ Signature & content template"},
    "chsettings.watermark_button": {"fa": "🖼 واترمارک/لوگو", "ar": "🖼 العلامة المائية/الشعار", "en": "🖼 Watermark/logo"},
    "chsettings.formatting_button": {"fa": "🧹 پاکسازی و قالب‌مندی متن", "ar": "🧹 تنظيف وتنسيق النص", "en": "🧹 Caption cleanup & formatting"},
    "chsettings.rubika_button": {"fa": "🔄 اتصال به روبیکا", "ar": "🔄 الربط بروبيكا", "en": "🔄 Connect to Rubika"},
    "chsettings.bale_button": {"fa": "🔄 اتصال به بله", "ar": "🔄 الربط ببله", "en": "🔄 Connect to Bale"},
    "chsettings.eitaa_button": {"fa": "🔄 اتصال به ایتا", "ar": "🔄 الربط بإيتا", "en": "🔄 Connect to Eitaa"},
    "chsettings.soroush_button": {"fa": "🔄 اتصال به سروش پلاس", "ar": "🔄 الربط بسروش بلس", "en": "🔄 Connect to Soroush Plus"},
    "chsettings.igap_button": {"fa": "🔄 اتصال به آیگپ", "ar": "🔄 الربط بآيگپ", "en": "🔄 Connect to iGap"},
    "chsettings.font_button": {"fa": "🔤 فونت این کانال", "ar": "🔤 خط هذه القناة", "en": "🔤 This channel's font"},
    "chsettings.instagram_button": {"fa": "🎴 تولید محتوای تصویری", "ar": "🎴 إنشاء محتوى مرئي", "en": "🎴 Generate image content"},
    "chsettings.cleanup_button": {"fa": "🧹 پاکسازی پیش‌فرض متن", "ar": "🧹 التنظيف الافتراضي للنص", "en": "🧹 Default text cleanup"},

    # --- "🎬 محتوای اینستاگرامی" (per-channel content generation) ---
    "ig.menu_title": {"fa": "🎴 تولید محتوای تصویری — {name}\n\nنوع محتوایی که می‌خوای بسازی رو انتخاب کن:", "ar": "🎴 إنشاء محتوى مرئي — {name}\n\nاختر نوع المحتوى الذي تريد إنشاءه:", "en": "🎴 Generate image content — {name}\n\nPick a content type:"},
    "ig.kind.story_single": {"fa": "📰 استوری تک‌خبر", "ar": "📰 ستوري خبر واحد", "en": "📰 Single-news story"},
    "ig.kind.story_digest": {"fa": "📑 استوری پنج‌خبر", "ar": "📑 ستوري خمس أخبار", "en": "📑 Five-news story"},
    "ig.kind.video_cover": {"fa": "🎬 کاور ویدیو (ریلز)", "ar": "🎬 غلاف فيديو (ريلز)", "en": "🎬 Video cover (reels)"},
    "ig.kind.post_single": {"fa": "🖼 پست تک‌اسلایدی", "ar": "🖼 منشور بشريحة واحدة", "en": "🖼 Single-slide post"},
    "ig.kind.post_multi": {"fa": "📚 پست چنداسلایدی", "ar": "📚 منشور متعدد الشرائح", "en": "📚 Multi-slide post"},
    "ig.status_default": {"fa": "🖼 وضعیت فعلی: تصویر نمونه‌ی پیش‌فرض", "ar": "🖼 الحالة الحالية: صورة النموذج الافتراضية", "en": "🖼 Current: default sample image"},
    "ig.status_custom": {"fa": "🎨 وضعیت فعلی: تصویر سفارشی شما", "ar": "🎨 الحالة الحالية: صورتك المخصصة", "en": "🎨 Current: your custom image"},
    "ig.status_removed": {"fa": "⬛ وضعیت فعلی: بدون تصویر پس‌زمینه (پیش‌فرض حذف شده)", "ar": "⬛ الحالة الحالية: بلا صورة خلفية (تم حذف الافتراضي)", "en": "⬛ Current: no background image (default removed)"},
    "ig.create_button": {"fa": "🎬 ساخت", "ar": "🎬 إنشاء", "en": "🎬 Create"},
    "ig.remove_default_button": {"fa": "🗑 حذف تصویر پیش‌فرض", "ar": "🗑 حذف الصورة الافتراضية", "en": "🗑 Remove default image"},
    "ig.restore_default_button": {"fa": "↩️ بازگردانی تصویر پیش‌فرض", "ar": "↩️ استعادة الصورة الافتراضية", "en": "↩️ Restore default image"},
    "ig.revert_to_default_button": {"fa": "♻️ بازگشت به تصویر پیش‌فرض", "ar": "♻️ العودة للصورة الافتراضية", "en": "♻️ Revert to default image"},
    "ig.change_background_button": {"fa": "🖼 تغییر تصویر و تنظیمات", "ar": "🖼 تغيير الصورة والإعدادات", "en": "🖼 Change image & settings"},
    "ig.default_removed_msg": {"fa": "✅ تصویر پیش‌فرض حذف شد — از این پس بدون تصویر پس‌زمینه ساخته می‌شود، مگر تصویر سفارشی خودتون رو تنظیم کنید.", "ar": "✅ تم حذف الصورة الافتراضية.", "en": "✅ Default image removed."},
    "ig.default_restored_msg": {"fa": "✅ تصویر پیش‌فرض بازگردانی شد.", "ar": "✅ تمت استعادة الصورة الافتراضية.", "en": "✅ Default image restored."},
    "ig.reverted_to_default_msg": {"fa": "✅ به تصویر پیش‌فرض بازگشتید.", "ar": "✅ عدت للصورة الافتراضية.", "en": "✅ Reverted to the default image."},
    "ig.ask_custom_background": {"fa": "تصویر پس‌زمینه‌ی دلخواهتون رو بفرستید (به‌صورت عکس، نه فایل):", "ar": "أرسل صورة الخلفية التي تريدها:", "en": "Send your custom background image (as a photo, not a file):"},
    "ig.invalid_background": {"fa": "لطفاً یک عکس بفرستید:", "ar": "يرجى إرسال صورة:", "en": "Please send an image:"},
    "ig.custom_background_saved_msg": {"fa": "✅ تصویر سفارشی ذخیره شد و از این پس استفاده می‌شود.", "ar": "✅ تم حفظ الصورة المخصصة.", "en": "✅ Custom image saved."},
    "ig.ask_title": {"fa": "عنوان محتوا رو بفرستید:", "ar": "أرسل عنوان المحتوى:", "en": "Send the content's title:"},
    "ig.ask_headline": {"fa": "تیتر اصلی استوری رو بفرستید:", "ar": "أرسل عنوان الستوري الرئيسي:", "en": "Send the story's main headline:"},
    "ig.ask_body": {"fa": "متن توضیح رو بفرستید (برای رد شدن، `-` بفرستید):", "ar": "أرسل نص الوصف (أرسل `-` للتخطي):", "en": "Send the body text (send `-` to skip):"},
    "ig.ask_items": {"fa": "تا ۵ خبر بفرستید، هرکدوم توی یک خط جدا:", "ar": "أرسل حتى ٥ أخبار، كل خبر في سطر منفصل:", "en": "Send up to 5 items, one per line:"},
    "ig.invalid_items": {"fa": "حداقل یک خط بفرستید:", "ar": "أرسل سطرًا واحدًا على الأقل:", "en": "Send at least one line:"},
    "ig.preview_caption": {
        "fa": "این پیش‌نمایش آماده‌شده است. کپشن بذار و بفرستش برای کانال، یا بدون ارسال ذخیره‌اش کن، یا ویرایشش کن:",
        "ar": "هذه معاينة جاهزة. أضف كابشن وأرسلها للقناة، أو احفظها بدون إرسال، أو عدّلها:",
        "en": "Here's your preview. Add a caption and send it to the channel, save it without sending, or edit it:",
    },
    "ig.send_caption_button": {"fa": "📝 تعیین کپشن و ارسال در کانال", "ar": "📝 تحديد الكابشن والإرسال للقناة", "en": "📝 Set caption & send to channel"},
    "ig.save_draft_button": {"fa": "💾 نیازی به ارسال در کانال نیست", "ar": "💾 لا حاجة للإرسال للقناة", "en": "💾 No need to send to the channel"},
    "ig.edit_button": {"fa": "✏️ ویرایش", "ar": "✏️ تعديل", "en": "✏️ Edit"},
    "ig.ask_caption": {"fa": "کپشن رو بفرستید (برای رد شدن، `-` بفرستید):", "ar": "أرسل الكابشن (أرسل `-` للتخطي):", "en": "Send the caption (send `-` to skip):"},
    "ig.saved_as_draft_msg": {
        "fa": "✅ ذخیره شد — تا ۲۴ ساعت آینده از «🕘 تولیدات اخیر» می‌تونید ویرایشش کنید یا برای کانال بفرستیدش.",
        "ar": "✅ تم الحفظ — يمكنك تعديله أو إرساله من «🕘 المنتجات الأخيرة» خلال ٢٤ ساعة.",
        "en": "✅ Saved — you can edit or send it from \"🕘 Recent productions\" for the next 24 hours.",
    },
    "ig.recent_button": {"fa": "🕘 تولیدات اخیر", "ar": "🕘 المنتجات الأخيرة", "en": "🕘 Recent productions"},
    "ig.recent_title": {"fa": "🕘 تولیدات اخیر (تا ۲۴ ساعت پس از ساخت قابل ویرایش‌اند):", "ar": "🕘 المنتجات الأخيرة (قابلة للتعديل حتى ٢٤ ساعة):", "en": "🕘 Recent productions (editable for 24h after creation):"},
    "ig.recent_empty": {"fa": "چیزی برای نمایش نیست.", "ar": "لا يوجد شيء لعرضه.", "en": "Nothing to show."},
    "ig.sent_msg": {"fa": "✅ ارسال شد ({sent} از {total}).", "ar": "✅ تم الإرسال ({sent} من {total}).", "en": "✅ Sent ({sent} of {total})."},
    "chsettings.queue_button": {"fa": "📋 صف انتشار", "ar": "📋 قائمة الانتظار", "en": "📋 Publish queue"},

    # --- per-channel signature ---
    "chsig.title": {"fa": "✍️ امضای این کانال:", "ar": "✍️ توقيع هذه القناة:", "en": "✍️ This channel's signature:"},
    "chsig.current_none": {"fa": "فعلاً امضایی برای این کانال تنظیم نشده.", "ar": "لا يوجد توقيع محدد لهذه القناة بعد.", "en": "No signature set for this channel yet."},
    "chsig.current": {"fa": "امضای فعلی این کانال:\n«{text}»", "ar": "التوقيع الحالي:\n«{text}»", "en": "Current signature:\n“{text}”"},
    "chsig.add_button": {"fa": "➕ افزودن امضا", "ar": "➕ إضافة توقيع", "en": "➕ Add signature"},
    "chsig.change_button": {"fa": "✏️ تغییر امضا", "ar": "✏️ تغيير التوقيع", "en": "✏️ Change signature"},
    "chsig.delete_button": {"fa": "🗑 حذف امضا", "ar": "🗑 حذف التوقيع", "en": "🗑 Delete signature"},
    "chsig.ask_text": {"fa": "متن امضا را ارسال کنید (به انتهای پیام‌های این کانال اضافه می‌شود):", "ar": "أرسل نص التوقيع:", "en": "Send the signature text:"},
    "chsig.invalid_text": {"fa": "متن امضا نمی‌تواند خالی باشد. دوباره ارسال کنید:", "ar": "لا يمكن أن يكون التوقيع فارغًا.", "en": "Signature text can't be empty. Send it again:"},
    "chsig.set_done": {"fa": "✅ امضای این کانال تنظیم شد.", "ar": "✅ تم ضبط التوقيع.", "en": "✅ Signature set for this channel."},
    "chsig.cleared": {"fa": "امضای این کانال حذف شد.", "ar": "تمت إزالة التوقيع.", "en": "Signature cleared for this channel."},
    "chsig.current_default": {"fa": "امضای پیش‌فرض روی این کانال فعال است:\n«{text}»", "ar": "التوقيع الافتراضي مُفعّل لهذه القناة:\n«{text}»", "en": "The default signature is active for this channel:\n“{text}”"},
    "chsig.disable_default_button": {"fa": "❌ حذف امضای پیش‌فرض", "ar": "❌ إزالة التوقيع الافتراضي", "en": "❌ Remove default signature"},
    "chsig.enable_default_button": {"fa": "✅ فعال‌سازی امضای پیش‌فرض", "ar": "✅ تفعيل التوقيع الافتراضي", "en": "✅ Enable default signature"},

    # --- per-channel watermark ---
    "chwm.title": {"fa": "🖼 واترمارک این کانال:", "ar": "🖼 العلامة المائية لهذه القناة:", "en": "🖼 This channel's watermark:"},

    # --- per-channel font (🎴 تولید محتوای تصویری) ---
    "chfont.menu_title": {"fa": "🔤 فونت‌های «{name}» برای تولید محتوای تصویری:", "ar": "🔤 خطوط «{name}» لإنشاء المحتوى المرئي:", "en": "🔤 “{name}”'s fonts for image-content generation:"},
    "chfont.status_custom": {"fa": "فونت اختصاصی همین کانال تنظیم شده.", "ar": "تم تعيين خط خاص بهذه القناة.", "en": "A custom font is set for this channel."},
    "chfont.status_platform_default": {"fa": "از فونت پیش‌فرض پلتفرم استفاده می‌شود.", "ar": "يُستخدم الخط الافتراضي للمنصة.", "en": "Using the platform's default font."},
    "chfont.replace_button": {"fa": "🔤 تغییر فونت", "ar": "🔤 تغيير الخط", "en": "🔤 Change font"},
    "chfont.revert_button": {"fa": "↩️ بازگشت به پیش‌فرض پلتفرم", "ar": "↩️ العودة إلى افتراضي المنصة", "en": "↩️ Revert to the platform default"},
    "chfont.reverted_msg": {"fa": "✅ به فونت پیش‌فرض پلتفرم بازگشت.", "ar": "✅ عاد إلى الخط الافتراضي للمنصة.", "en": "✅ Reverted to the platform default font."},
    "chfont.current_font_caption": {"fa": "فونت فعلی: {name}", "ar": "الخط الحالي: {name}", "en": "Current font: {name}"},
    "chfont.ask_upload": {
        "fa": "فایل فونت جدید این کانال را به‌صورت فایل (سند) با پسوند ttf. یا otf. بفرستید:",
        "ar": "أرسل ملف الخط الجديد لهذه القناة كملف (مستند) بامتداد ttf. أو otf.:",
        "en": "Send this channel's new font as a file (document), with a .ttf or .otf extension:",
    },
    "chfont.invalid_upload": {
        "fa": "لطفاً فایل فونت را به‌صورت سند (فایل) با پسوند ttf. یا otf. بفرستید — نه عکس یا متن.",
        "ar": "يرجى إرسال ملف الخط كمستند بامتداد ttf. أو otf. — ليس صورة أو نصًا.",
        "en": "Please send the font as a document with a .ttf or .otf extension — not a photo or text.",
    },
    "chfont.replaced_msg": {"fa": "✅ فونت این کانال جایگزین شد.", "ar": "✅ تم استبدال خط هذه القناة.", "en": "✅ This channel's font was replaced."},

    # --- per-channel caption cleanup ---
    "chfmt.title": {"fa": "🧹 قوانین پاکسازی متن این کانال:", "ar": "🧹 قواعد تنظيف النص لهذه القناة:", "en": "🧹 This channel's caption cleanup rules:"},

    # --- 🆔🔗 default cleanup rules (telegram_id/hashtag/link/hyperlink) —
    # shared labels/examples/scope wording between the per-channel screen
    # (chcleanup.*) and the platform admin screen (padmin.userdefaults_
    # cleanup_*), since both list the exact same six rules.
    "cleanup.rule.telegram_id": {"fa": "🆔 حذف آیدی‌های تلگرامی", "ar": "🆔 إزالة معرّفات تيليجرام", "en": "🆔 Remove Telegram IDs"},
    "cleanup.rule.hashtag": {"fa": "#️⃣ حذف هشتگ‌ها", "ar": "#️⃣ إزالة الهاشتاجات", "en": "#️⃣ Remove hashtags"},
    "cleanup.rule.external_link": {"fa": "🔗 حذف لینک‌های خارجی", "ar": "🔗 إزالة الروابط الخارجية", "en": "🔗 Remove external links"},
    "cleanup.rule.internal_link": {"fa": "🔗 حذف لینک‌های داخلی", "ar": "🔗 إزالة الروابط الداخلية", "en": "🔗 Remove internal links"},
    "cleanup.rule.external_hyperlink": {"fa": "🔗 حذف هایپرلینک‌های خارجی", "ar": "🔗 إزالة الروابط النصية الخارجية", "en": "🔗 Remove external hyperlinks"},
    "cleanup.rule.internal_hyperlink": {"fa": "🔗 حذف هایپرلینک‌های داخلی", "ar": "🔗 إزالة الروابط النصية الداخلية", "en": "🔗 Remove internal hyperlinks"},
    "cleanup.rule_example.telegram_id": {
        "fa": "مثال: «این خبر را @account فرستاد» ← با «کل خط» کل خط حذف می‌شود؛ با «فقط آیدی» فقط @account حذف و بقیهٔ خط می‌ماند.",
        "ar": "مثال: «أرسل @account هذا الخبر» ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «المعرّف فقط» يُحذف @account فقط.",
        "en": "Example: “this was posted by @account” → “whole line” drops the whole line; “ID only” removes just @account, keeping the rest.",
    },
    "cleanup.rule_example.hashtag": {
        "fa": "مثال: «متن خبر #فوری #مهم» ← با «کل خط» کل خط حذف می‌شود؛ با «فقط هشتگ» فقط هشتگ‌ها حذف و بقیهٔ خط می‌ماند.",
        "ar": "مثال: «نص الخبر #عاجل #مهم» ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «الهاشتاج فقط» تُحذف الهاشتاجات فقط.",
        "en": "Example: “breaking news #urgent #important” → “whole line” drops the whole line; “hashtag only” removes just the hashtags.",
    },
    "cleanup.rule_example.external_link": {
        "fa": "مثال: «ادامه در: https://example.com» ← با «کل خط» کل خط حذف می‌شود؛ با «فقط لینک» فقط لینک حذف و بقیهٔ خط می‌ماند.",
        "ar": "مثال: «التفاصيل: https://example.com» ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «الرابط فقط» يُحذف الرابط فقط.",
        "en": "Example: “more at: https://example.com” → “whole line” drops the whole line; “link only” removes just the URL.",
    },
    "cleanup.rule_example.internal_link": {
        "fa": "مثال: «کانال ما: https://t.me/channel» ← با «کل خط» کل خط حذف می‌شود؛ با «فقط لینک» فقط لینک حذف و بقیهٔ خط می‌ماند.",
        "ar": "مثال: «قناتنا: https://t.me/channel» ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «الرابط فقط» يُحذف الرابط فقط.",
        "en": "Example: “our channel: https://t.me/channel” → “whole line” drops the whole line; “link only” removes just the URL.",
    },
    "cleanup.rule_example.external_hyperlink": {
        "fa": "مثال: متنی که کلمهٔ «اینجا» در آن به یک سایت خارجی لینک شده ← با «کل خط» کل خط حذف می‌شود؛ با «فقط لینک» فقط حالت لینک‌بودن حذف و متن «اینجا» می‌ماند.",
        "ar": "مثال: نص فيه كلمة «هنا» مرتبطة بموقع خارجي ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «الرابط فقط» تبقى الكلمة بدون الرابط.",
        "en": "Example: text where the word “here” is hyperlinked to an outside site → “whole line” drops the whole line; “link only” unlinks it, keeping the word “here”.",
    },
    "cleanup.rule_example.internal_hyperlink": {
        "fa": "مثال: متنی که کلمه‌ای در آن به یک کانال/ربات تلگرامی لینک شده ← با «کل خط» کل خط حذف می‌شود؛ با «فقط لینک» فقط حالت لینک‌بودن حذف و متن باقی می‌ماند.",
        "ar": "مثال: نص فيه كلمة مرتبطة بقناة/بوت تيليجرام ← مع «السطر كاملاً» يُحذف السطر بالكامل؛ مع «الرابط فقط» تبقى الكلمة بدون الرابط.",
        "en": "Example: text where a word is hyperlinked to a Telegram channel/bot → “whole line” drops the whole line; “link only” unlinks it, keeping the word.",
    },
    "cleanup.status_on": {"fa": "✅ فعال", "ar": "✅ مفعّل", "en": "✅ On"},
    "cleanup.status_off": {"fa": "❌ غیرفعال", "ar": "❌ معطّل", "en": "❌ Off"},
    "cleanup.scope_line": {"fa": "کل خط", "ar": "السطر كاملاً", "en": "Whole line"},
    "cleanup.scope_match": {"fa": "فقط بخش پیدا‌شده", "ar": "الجزء المطابق فقط", "en": "Match only"},
    "cleanup.scope_setting_label": {"fa": "⚙️ دامنهٔ حذف:", "ar": "⚙️ نطاق الحذف:", "en": "⚙️ Removal scope:"},
    "cleanup.general_rule_label": {"fa": "🧹 قواعد پیش‌فرض عمومی (لینک خام/آیدی تنها در یک خط، «ادامه مطلب»، «منبع:»)", "ar": "🧹 القواعد الافتراضية العامة (رابط/معرّف بمفرده في السطر، «تابع القراءة»، «المصدر:»)", "en": "🧹 General default rules (bare link/ID alone on a line, “read more”, “Source:”)"},

    # --- per-channel default cleanup rules (🧹 پاکسازی پیش‌فرض متن) ---
    "chcleanup.title": {
        "fa": "🧹 پاکسازی پیش‌فرض متن «{name}»:\n\nروی دکمهٔ روشن/خاموش هر مورد بزنید تا آن قانون را برای همین کانال فعال یا غیرفعال کنید؛ روی دکمهٔ «کل خط/فقط بخش پیدا‌شده» بزنید تا دامنهٔ حذف آن را عوض کنید. برای دیدن مثال هر مورد، روی عنوانش بزنید.",
        "ar": "🧹 التنظيف الافتراضي لنص «{name}»:\n\nاضغط زر التفعيل/التعطيل لكل قاعدة لتشغيلها أو إيقافها لهذه القناة؛ اضغط زر «السطر كاملاً/الجزء المطابق فقط» لتغيير نطاق الحذف. لعرض مثال كل قاعدة اضغط على عنوانها.",
        "en": "🧹 “{name}”'s default text cleanup:\n\nTap a rule's on/off button to toggle it for this channel; tap its “whole line/match only” button to change its removal scope. Tap a rule's title to see an example.",
    },

    # --- platform admin: default cleanup rules (🧹 پاکسازی پیش‌فرض متن) ---
    "padmin.userdefaults_cleanup_button": {"fa": "🧹 پاکسازی پیش‌فرض متن", "ar": "🧹 التنظيف الافتراضي للنص", "en": "🧹 Default text cleanup"},
    "padmin.userdefaults_cleanup_title": {
        "fa": "🧹 پاکسازی پیش‌فرض متن برای همهٔ کاربران:\n\nروی دکمهٔ روشن/خاموش هر مورد بزنید تا آن قانون را به‌صورت پیش‌فرض برای همهٔ کانال‌ها فعال یا غیرفعال کنید (هر کانال می‌تواند از صفحهٔ خودش این را override کند)؛ روی دکمهٔ «کل خط/فقط بخش پیدا‌شده» بزنید تا دامنهٔ حذف آن را عوض کنید. برای دیدن مثال هر مورد، روی عنوانش بزنید.",
        "ar": "🧹 التنظيف الافتراضي للنص لجميع المستخدمين:\n\nاضغط زر التفعيل/التعطيل لكل قاعدة لتشغيلها أو إيقافها افتراضيًا لجميع القنوات (يمكن لكل قناة تجاوز هذا من صفحتها الخاصة)؛ اضغط زر «السطر كاملاً/الجزء المطابق فقط» لتغيير نطاق الحذف. لعرض مثال كل قاعدة اضغط على عنوانها.",
        "en": "🧹 Default text cleanup for all users:\n\nTap a rule's on/off button to toggle it as the default for every channel (a channel can override this from its own screen); tap its “whole line/match only” button to change its removal scope. Tap a rule's title to see an example.",
    },

    # --- per-channel Rubika link ---
    "chrub.title": {"fa": "🔄 اتصال این کانال به روبیکا:", "ar": "🔄 ربط هذه القناة بروبيكا:", "en": "🔄 This channel's Rubika link:"},
    "chrub.rubika_button": {"fa": "روبیکا", "ar": "روبيكا", "en": "Rubika"},
    "chrub.current_none": {"fa": "این کانال به هیچ مقصد روبیکایی وصل نیست.", "ar": "هذه القناة غير مرتبطة بأي وجهة روبيكا.", "en": "This channel isn't linked to any Rubika destination."},
    "chrub.current": {"fa": "الان وصل است به: «{name}»", "ar": "متصلة حاليًا بـ: «{name}»", "en": "Currently linked to: “{name}”"},
    "chrub.unlink_button": {"fa": "❌ قطع اتصال", "ar": "❌ فصل الاتصال", "en": "❌ Unlink"},
    "chrub.new_button": {"fa": "➕ افزودن مقصد جدید روبیکا", "ar": "➕ إضافة وجهة روبيكا جديدة", "en": "➕ Add a new Rubika destination"},
    "chrub.linked": {"fa": "✅ این کانال به «{name}» وصل شد.", "ar": "✅ تم الربط بـ «{name}»", "en": "✅ Linked to “{name}”."},
    "chrub.unlinked": {"fa": "اتصال قطع شد.", "ar": "تم فصل الاتصال.", "en": "Unlinked."},
    "chrub.ask_dest_name": {"fa": "یک اسم دلخواه برای این مقصد روبیکا بفرستید:", "ar": "أرسل اسمًا لوجهة روبيكا هذه:", "en": "Send a name for this Rubika destination:"},
    "chrub.ask_dest_chat_id": {
        "fa": "اول ربات {bot_link} را در آن کانال/گروه روبیکایی ادمین کنید، بعد شناسه چت (chat_id) همان مقصد را بفرستید:",
        "ar": "أولًا اجعل البوت {bot_link} مشرفًا في تلك القناة/المجموعة على روبيكا، ثم أرسل معرف الدردشة (chat_id):",
        "en": "First make {bot_link} an admin in that Rubika channel/group, then send its chat_id:",
    },
    "chrub.not_configured": {
        "fa": "این قابلیت هنوز توسط پلتفرم راه‌اندازی نشده — با پشتیبانی تماس بگیرید.",
        "ar": "هذه الميزة لم تُفعَّل بعد من قبل المنصة — تواصل مع الدعم.",
        "en": "This feature hasn't been set up by the platform yet — contact support.",
    },
    "chrub.testing_connection": {"fa": "⏳ در حال تست اتصال...", "ar": "⏳ جارٍ اختبار الاتصال...", "en": "⏳ Testing the connection..."},
    "chrub.connection_failed": {"fa": "❌ اتصال ناموفق بود: {error}", "ar": "❌ فشل الاتصال: {error}", "en": "❌ Connection failed: {error}"},
    "chrub.retry_button": {"fa": "🔄 تلاش دوباره", "ar": "🔄 إعادة المحاولة", "en": "🔄 Try again"},
    "chrub.cancel_button": {"fa": "🔙 انصراف", "ar": "🔙 إلغاء", "en": "🔙 Cancel"},

    # --- per-channel Bale link ---
    "chbale.title": {"fa": "🔄 اتصال این کانال به بله:", "ar": "🔄 ربط هذه القناة ببله:", "en": "🔄 This channel's Bale link:"},
    "chbale.current_none": {"fa": "این کانال به هیچ مقصد بله‌ای وصل نیست.", "ar": "هذه القناة غير مرتبطة بأي وجهة بله.", "en": "This channel isn't linked to any Bale destination."},
    "chbale.current": {"fa": "الان وصل است به: «{name}»", "ar": "متصلة حاليًا بـ: «{name}»", "en": "Currently linked to: “{name}”"},
    "chbale.unlink_button": {"fa": "❌ قطع اتصال", "ar": "❌ فصل الاتصال", "en": "❌ Unlink"},
    "chbale.new_button": {"fa": "➕ افزودن مقصد جدید بله", "ar": "➕ إضافة وجهة بله جديدة", "en": "➕ Add a new Bale destination"},
    "chbale.linked": {"fa": "✅ این کانال به «{name}» وصل شد.", "ar": "✅ تم الربط بـ «{name}»", "en": "✅ Linked to “{name}”."},
    "chbale.unlinked": {"fa": "اتصال قطع شد.", "ar": "تم فصل الاتصال.", "en": "Unlinked."},
    "chbale.ask_dest_name": {"fa": "یک اسم دلخواه برای این مقصد بله بفرستید:", "ar": "أرسل اسمًا لوجهة بله هذه:", "en": "Send a name for this Bale destination:"},
    "chbale.ask_dest_chat_id": {
        "fa": "اول ربات {bot_link} را در آن کانال/گروه بله ادمین کنید، بعد شناسه چت (chat_id) همان مقصد را بفرستید:",
        "ar": "أولًا اجعل البوت {bot_link} مشرفًا في تلك القناة/المجموعة على بله، ثم أرسل معرف الدردشة (chat_id):",
        "en": "First make {bot_link} an admin in that Bale channel/group, then send its chat_id:",
    },
    "chbale.not_configured": {
        "fa": "این قابلیت هنوز توسط پلتفرم راه‌اندازی نشده — با پشتیبانی تماس بگیرید.",
        "ar": "هذه الميزة لم تُفعَّل بعد من قبل المنصة — تواصل مع الدعم.",
        "en": "This feature hasn't been set up by the platform yet — contact support.",
    },
    "chbale.testing_connection": {"fa": "⏳ در حال تست اتصال...", "ar": "⏳ جارٍ اختبار الاتصال...", "en": "⏳ Testing the connection..."},
    "chbale.connection_failed": {"fa": "❌ اتصال ناموفق بود: {error}", "ar": "❌ فشل الاتصال: {error}", "en": "❌ Connection failed: {error}"},
    "chbale.retry_button": {"fa": "🔄 تلاش دوباره", "ar": "🔄 إعادة المحاولة", "en": "🔄 Try again"},
    "chbale.cancel_button": {"fa": "🔙 انصراف", "ar": "🔙 إلغاء", "en": "🔙 Cancel"},
    "chbale.test_message": {
        "fa": "✅ پیام آزمایشی از دستیار مدیر — در حال راه‌اندازی این مقصد.",
        "ar": "✅ رسالة اختبار من دستیار مدیر — جارٍ إعداد هذه الوجهة.",
        "en": "✅ Test message from Dastyar Platform — setting up this destination.",
    },

    # --- per-channel Eitaa link ---
    "cheitaa.title": {"fa": "🔄 اتصال این کانال به ایتا:", "ar": "🔄 ربط هذه القناة بإيتا:", "en": "🔄 This channel's Eitaa link:"},
    "cheitaa.current_none": {"fa": "این کانال به هیچ مقصد ایتایی وصل نیست.", "ar": "هذه القناة غير مرتبطة بأي وجهة إيتا.", "en": "This channel isn't linked to any Eitaa destination."},
    "cheitaa.current": {"fa": "الان وصل است به: «{name}»", "ar": "متصلة حاليًا بـ: «{name}»", "en": "Currently linked to: “{name}”"},
    "cheitaa.unlink_button": {"fa": "❌ قطع اتصال", "ar": "❌ فصل الاتصال", "en": "❌ Unlink"},
    "cheitaa.new_button": {"fa": "➕ افزودن مقصد جدید ایتا", "ar": "➕ إضافة وجهة إيتا جديدة", "en": "➕ Add a new Eitaa destination"},
    "cheitaa.linked": {"fa": "✅ این کانال به «{name}» وصل شد.", "ar": "✅ تم الربط بـ «{name}»", "en": "✅ Linked to “{name}”."},
    "cheitaa.unlinked": {"fa": "اتصال قطع شد.", "ar": "تم فصل الاتصال.", "en": "Unlinked."},
    "cheitaa.ask_dest_name": {"fa": "یک اسم دلخواه برای این مقصد ایتا بفرستید:", "ar": "أرسل اسمًا لوجهة إيتا هذه:", "en": "Send a name for this Eitaa destination:"},
    "cheitaa.ask_dest_chat_id": {
        "fa": "اول ربات «ایتایار» (eitaayar) را در آن کانال/گروه ایتا ادمین کنید، بعد شناسه چت (chat_id) همان مقصد را بفرستید:",
        "ar": "أولًا اجعل بوت «إيتايار» (eitaayar) مشرفًا في تلك القناة/المجموعة على إيتا، ثم أرسل معرف الدردشة (chat_id):",
        "en": "First make the \"eitaayar\" bot an admin in that Eitaa channel/group, then send its chat_id:",
    },
    "cheitaa.not_configured": {
        "fa": "این قابلیت هنوز توسط پلتفرم راه‌اندازی نشده — با پشتیبانی تماس بگیرید.",
        "ar": "هذه الميزة لم تُفعَّل بعد من قبل المنصة — تواصل مع الدعم.",
        "en": "This feature hasn't been set up by the platform yet — contact support.",
    },
    "cheitaa.testing_connection": {"fa": "⏳ در حال تست اتصال...", "ar": "⏳ جارٍ اختبار الاتصال...", "en": "⏳ Testing the connection..."},
    "cheitaa.connection_failed": {"fa": "❌ اتصال ناموفق بود: {error}", "ar": "❌ فشل الاتصال: {error}", "en": "❌ Connection failed: {error}"},
    "cheitaa.retry_button": {"fa": "🔄 تلاش دوباره", "ar": "🔄 إعادة المحاولة", "en": "🔄 Try again"},
    "cheitaa.cancel_button": {"fa": "🔙 انصراف", "ar": "🔙 إلغاء", "en": "🔙 Cancel"},
    "cheitaa.test_message": {
        "fa": "✅ پیام آزمایشی از دستیار مدیر — در حال راه‌اندازی این مقصد.",
        "ar": "✅ رسالة اختبار من دستیار مدیر — جارٍ إعداد هذه الوجهة.",
        "en": "✅ Test message from Dastyar Platform — setting up this destination.",
    },

    # --- per-channel Soroush Plus link ---
    "chsoroush.title": {"fa": "🔄 اتصال این کانال به سروش پلاس:", "ar": "🔄 ربط هذه القناة بسروش بلس:", "en": "🔄 This channel's Soroush Plus link:"},
    "chsoroush.current_none": {"fa": "این کانال به هیچ مقصد سروش پلاسی وصل نیست.", "ar": "هذه القناة غير مرتبطة بأي وجهة سروش بلس.", "en": "This channel isn't linked to any Soroush Plus destination."},
    "chsoroush.current": {"fa": "الان وصل است به: «{name}»", "ar": "متصلة حاليًا بـ: «{name}»", "en": "Currently linked to: “{name}”"},
    "chsoroush.unlink_button": {"fa": "❌ قطع اتصال", "ar": "❌ فصل الاتصال", "en": "❌ Unlink"},
    "chsoroush.new_button": {"fa": "➕ افزودن مقصد جدید سروش پلاس", "ar": "➕ إضافة وجهة سروش بلس جديدة", "en": "➕ Add a new Soroush Plus destination"},
    "chsoroush.linked": {"fa": "✅ این کانال به «{name}» وصل شد.", "ar": "✅ تم الربط بـ «{name}»", "en": "✅ Linked to “{name}”."},
    "chsoroush.unlinked": {"fa": "اتصال قطع شد.", "ar": "تم فصل الاتصال.", "en": "Unlinked."},
    "chsoroush.ask_dest_name": {"fa": "یک اسم دلخواه برای این مقصد سروش پلاس بفرستید:", "ar": "أرسل اسمًا لوجهة سروش بلس هذه:", "en": "Send a name for this Soroush Plus destination:"},
    "chsoroush.ask_dest_chat_id": {
        "fa": "اول ربات {bot_link} را در آن کانال/گروه سروش پلاس ادمین کنید، بعد شناسه چت (chat_id) همان مقصد را بفرستید:",
        "ar": "أولًا اجعل البوت {bot_link} مشرفًا في تلك القناة/المجموعة على سروش بلس، ثم أرسل معرف الدردشة (chat_id):",
        "en": "First make {bot_link} an admin in that Soroush Plus channel/group, then send its chat_id:",
    },
    "chsoroush.not_configured": {
        "fa": "این قابلیت هنوز توسط پلتفرم راه‌اندازی نشده — با پشتیبانی تماس بگیرید.",
        "ar": "هذه الميزة لم تُفعَّل بعد من قبل المنصة — تواصل مع الدعم.",
        "en": "This feature hasn't been set up by the platform yet — contact support.",
    },
    "chsoroush.testing_connection": {"fa": "⏳ در حال تست اتصال...", "ar": "⏳ جارٍ اختبار الاتصال...", "en": "⏳ Testing the connection..."},
    "chsoroush.connection_failed": {"fa": "❌ اتصال ناموفق بود: {error}", "ar": "❌ فشل الاتصال: {error}", "en": "❌ Connection failed: {error}"},
    "chsoroush.retry_button": {"fa": "🔄 تلاش دوباره", "ar": "🔄 إعادة المحاولة", "en": "🔄 Try again"},
    "chsoroush.cancel_button": {"fa": "🔙 انصراف", "ar": "🔙 إلغاء", "en": "🔙 Cancel"},
    "chsoroush.test_message": {
        "fa": "✅ پیام آزمایشی از دستیار مدیر — در حال راه‌اندازی این مقصد.",
        "ar": "✅ رسالة اختبار من دستیار مدیر — جارٍ إعداد هذه الوجهة.",
        "en": "✅ Test message from Dastyar Platform — setting up this destination.",
    },

    # --- per-channel iGap link ---
    "chigap.title": {"fa": "🔄 اتصال این کانال به آیگپ:", "ar": "🔄 ربط هذه القناة بآيگپ:", "en": "🔄 This channel's iGap link:"},
    "chigap.current_none": {"fa": "این کانال به هیچ مقصد آیگپی وصل نیست.", "ar": "هذه القناة غير مرتبطة بأي وجهة آيگپ.", "en": "This channel isn't linked to any iGap destination."},
    "chigap.current": {"fa": "الان وصل است به: «{name}»", "ar": "متصلة حاليًا بـ: «{name}»", "en": "Currently linked to: “{name}”"},
    "chigap.unlink_button": {"fa": "❌ قطع اتصال", "ar": "❌ فصل الاتصال", "en": "❌ Unlink"},
    "chigap.new_button": {"fa": "➕ افزودن مقصد جدید آیگپ", "ar": "➕ إضافة وجهة آيگپ جديدة", "en": "➕ Add a new iGap destination"},
    "chigap.linked": {"fa": "✅ این کانال به «{name}» وصل شد.", "ar": "✅ تم الربط بـ «{name}»", "en": "✅ Linked to “{name}”."},
    "chigap.unlinked": {"fa": "اتصال قطع شد.", "ar": "تم فصل الاتصال.", "en": "Unlinked."},
    "chigap.ask_dest_name": {"fa": "یک اسم دلخواه برای این مقصد آیگپ بفرستید:", "ar": "أرسل اسمًا لوجهة آيگپ هذه:", "en": "Send a name for this iGap destination:"},
    "chigap.ask_dest_chat_id": {
        "fa": "اول ربات {bot_link} را در آن کانال آیگپ ادمین کنید، بعد شناسه عددی (room_id) همان کانال را بفرستید:",
        "ar": "أولًا اجعل البوت {bot_link} مشرفًا في تلك القناة على آيگپ، ثم أرسل المعرف الرقمي (room_id):",
        "en": "First make {bot_link} an admin in that iGap channel, then send its numeric room_id:",
    },
    "chigap.not_configured": {
        "fa": "این قابلیت هنوز توسط پلتفرم راه‌اندازی نشده — با پشتیبانی تماس بگیرید.",
        "ar": "هذه الميزة لم تُفعَّل بعد من قبل المنصة — تواصل مع الدعم.",
        "en": "This feature hasn't been set up by the platform yet — contact support.",
    },
    "chigap.testing_connection": {"fa": "⏳ در حال تست اتصال...", "ar": "⏳ جارٍ اختبار الاتصال...", "en": "⏳ Testing the connection..."},
    "chigap.connection_failed": {"fa": "❌ اتصال ناموفق بود: {error}", "ar": "❌ فشل الاتصال: {error}", "en": "❌ Connection failed: {error}"},
    "chigap.retry_button": {"fa": "🔄 تلاش دوباره", "ar": "🔄 إعادة المحاولة", "en": "🔄 Try again"},
    "chigap.cancel_button": {"fa": "🔙 انصراف", "ar": "🔙 إلغاء", "en": "🔙 Cancel"},
    "chigap.test_message": {
        "fa": "✅ پیام آزمایشی از دستیار مدیر — در حال راه‌اندازی این مقصد.",
        "ar": "✅ رسالة اختبار من دستیار مدیر — جارٍ إعداد هذه الوجهة.",
        "en": "✅ Test message from Dastyar Platform — setting up this destination.",
    },

    # --- per-channel default publish queue mode ---
    "chq.title": {"fa": "📋 حالت پیش‌فرض صف انتشار این کانال:", "ar": "📋 وضع قائمة الانتظار الافتراضي لهذه القناة:", "en": "📋 This channel's default publish queue mode:"},
    "chq.current": {"fa": "حالت فعلی: {mode}", "ar": "الوضع الحالي: {mode}", "en": "Current mode: {mode}"},
    "chq.mode.IMMEDIATE": {"fa": "⚡️ فوری", "ar": "⚡️ فوري", "en": "⚡️ Immediate"},
    "chq.mode.SCHEDULED": {"fa": "🕒 زمان‌دار", "ar": "🕒 مجدول", "en": "🕒 Scheduled"},
    "chq.mode.RECURRING": {"fa": "🔁 دوره‌ای/تکرارشونده", "ar": "🔁 متكرر", "en": "🔁 Recurring"},
    "chq.mode.MANUAL_APPROVAL": {"fa": "📝 پیش‌نویس", "ar": "📝 مسودة", "en": "📝 Draft"},
    "chq.ask_delay": {"fa": "محتوایی که برای این کانال بفرستید، چند دقیقه بعد منتشر شود؟", "ar": "بعد كم دقيقة يُنشر المحتوى المرسل لهذه القناة؟", "en": "How many minutes after content arrives for this channel should it publish?"},
    "chq.delay_preset_button": {"fa": "{minutes} دقیقه", "ar": "{minutes} دقيقة", "en": "{minutes} minutes"},
    "chq.delay_custom_button": {"fa": "✏️ عدد دلخواه", "ar": "✏️ رقم مخصص", "en": "✏️ Custom number"},
    "chq.ask_custom_delay": {"fa": "چند دقیقه تاخیر؟ یک عدد ارسال کنید:", "ar": "كم دقيقة تأخير؟ أرسل رقمًا:", "en": "How many minutes of delay? Send a number:"},
    "chq.invalid_delay": {"fa": "باید یک عدد صحیح مثبت باشد. دوباره ارسال کنید:", "ar": "يجب أن يكون رقمًا صحيحًا موجبًا. أعد الإرسال:", "en": "Must be a positive whole number. Send it again:"},
    "chq.current_delay": {"fa": "با {minutes} دقیقه تاخیر از لحظه‌ی ارسال.", "ar": "بتأخير {minutes} دقيقة من لحظة الإرسال.", "en": "{minutes} minutes after the moment content arrives."},
    "chq.set_done": {"fa": "✅ حالت صف انتشار این کانال تنظیم شد.", "ar": "✅ تم الضبط.", "en": "✅ Queue mode set for this channel."},

    # --- content publishing: shared between auto_publish.py (the live
    # ambient "just send it" flow) and channel_settings.py's own recurring
    # schedule picker (چq:recur*) ---
    "content.no_channels": {
        "fa": "هنوز هیچ کانالی اضافه نکرده‌اید. ابتدا از منوی «📢 کانال‌ها» یک کانال اضافه کنید.",
        "ar": "لم تقم بإضافة أي قناة بعد. أضف قناة أولاً من قائمة «📢 القنوات».",
        "en": "You haven't added any channel yet. Add one first from “📢 Channels”.",
    },
    "content.queued": {"fa": "✅ به صف انتشار اضافه شد (کد پیگیری: {job_id}).", "ar": "✅ أُضيف إلى قائمة النشر (Job: {job_id}).", "en": "✅ Added to the publish queue (Job: {job_id})."},
    "content.published_now": {"fa": "✅ همین الان منتشر شد.", "ar": "✅ تم النشر الآن.", "en": "✅ Published just now."},
    "content.publish_failed": {"fa": "❌ انتشار انجام نشد.\nعلت: {error}", "ar": "❌ فشل النشر.\nالسبب: {error}", "en": "❌ Publishing failed.\nReason: {error}"},
    "content.scheduled": {
        "fa": "🕒 برای {date} ساعت {time} (به وقت ایران) زمان‌بندی شد (کد پیگیری: {job_id}).\nتوجه: زمان‌بندی فقط وقتی Redis و پردازشگر در حال اجرا باشند واقعاً ارسال می‌شود.",
        "ar": "🕒 تمت الجدولة ليوم {date} الساعة {time} (بتوقيت إيران) (Job: {job_id}).\nملاحظة: الجدولة تُرسَل فعليًا فقط عند تشغيل Redis وWorker.",
        "en": "🕒 Scheduled for {date} at {time} (Iran time) (Job: {job_id}).\nNote: a scheduled post only actually sends once Redis and the Worker are running.",
    },
    "content.recur_pick_days": {"fa": "چه روزهایی از هفته تکرار شود؟ (هیچ‌کدام = هر روز)", "ar": "في أي أيام الأسبوع يتكرر؟ (لا شيء = كل يوم)", "en": "Which days of the week? (none = every day)"},
    "content.recur_day.0": {"fa": "دوشنبه", "ar": "الإثنين", "en": "Monday"},
    "content.recur_day.1": {"fa": "سه‌شنبه", "ar": "الثلاثاء", "en": "Tuesday"},
    "content.recur_day.2": {"fa": "چهارشنبه", "ar": "الأربعاء", "en": "Wednesday"},
    "content.recur_day.3": {"fa": "پنجشنبه", "ar": "الخميس", "en": "Thursday"},
    "content.recur_day.4": {"fa": "جمعه", "ar": "الجمعة", "en": "Friday"},
    "content.recur_day.5": {"fa": "شنبه", "ar": "السبت", "en": "Saturday"},
    "content.recur_day.6": {"fa": "یکشنبه", "ar": "الأحد", "en": "Sunday"},
    "content.recur_days_done_button": {"fa": "✅ ادامه (انتخاب ساعت)", "ar": "✅ متابعة (اختيار الساعة)", "en": "✅ Continue (pick hours)"},
    "content.recur_pick_hours": {"fa": "چه ساعت‌هایی (به وقت ایران)؟ (هیچ‌کدام = هر ساعت)", "ar": "في أي ساعات (بتوقيت إيران)؟ (لا شيء = كل ساعة)", "en": "Which hours (Iran time)? (none = any hour)"},
    "content.recur_confirm_button": {"fa": "🚀 تأیید و فعال‌سازی", "ar": "🚀 تأكيد وتفعيل", "en": "🚀 Confirm & activate"},
    "content.recur_pick_minute": {"fa": "در چه دقیقه‌ای از ساعت ارسال شود؟", "ar": "في أي دقيقة من الساعة يُرسل؟", "en": "At which minute of the hour?"},
    "content.saved_as_draft": {
        "fa": "📝 به‌عنوان پیش‌نویس ذخیره شد (کد پیگیری: {job_id}) — این کانال روی حالت «پیش‌نویس» تنظیم شده؛ برای انتشار باید از بخش گزارش‌ها تأیید کنید.",
        "ar": "📝 حُفظ كمسودة (Job: {job_id}) — هذه القناة على وضع «مسودة»؛ يلزم التأكيد يدويًا للنشر.",
        "en": "📝 Saved as a draft (Job: {job_id}) — this channel is set to draft mode; it needs manual approval to publish.",
    },
    "content.need_subscription": {
        "fa": "🔒 انتشار محتوا بخشی از امکانات پولی است — ابتدا از منوی «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 نشر المحتوى ميزة مدفوعة — فعّل خطة أولاً من قائمة «💳 الاشتراك».",
        "en": "🔒 Publishing content is a paid feature — activate a plan first from “💳 Subscription”.",
    },


    # --- formatting / caption-cleanup rules (section 29, ported from Bot B's clean_caption.py) ---
    "fmtrule.list_title": {"fa": "🧹 قواعد پاکسازی و قالب‌بندی کپشن:", "ar": "🧹 قواعد تنظيف وتنسيق النص:", "en": "🧹 Caption cleanup & formatting rules:"},
    "fmtrule.new_button": {"fa": "➕ قاعده جدید", "ar": "➕ قاعدة جديدة", "en": "➕ New rule"},
    "fmtrule.defaults_on_button": {"fa": "✅ قواعد پیش‌فرض عمومی: فعال", "ar": "✅ القواعد الافتراضية العامة: مفعّلة", "en": "✅ General default rules: on"},
    "fmtrule.defaults_off_button": {"fa": "⛔️ قواعد پیش‌فرض عمومی: غیرفعال", "ar": "⛔️ القواعد الافتراضية العامة: معطّلة", "en": "⛔️ General default rules: off"},
    "fmtrule.defaults_explainer": {
        "fa": "«قواعد پیش‌فرض عمومی» بدون نیاز به تنظیم دستی این‌ها را خودکار حذف می‌کند: خط‌هایی که فقط یک لینک خام‌اند، خط‌هایی که فقط یک @یوزرنیم‌اند، عبارت‌های «ادامه مطلب»/«مشاهده کامل خبر»/«ادامه در سایت»، و خط‌های «منبع: ...».",
        "ar": "«القواعد الافتراضية العامة» تحذف تلقائيًا دون إعداد يدوي: الأسطر التي هي مجرد رابط خام، الأسطر التي هي مجرد @معرّف، عبارات «تابع القراءة»/«المصدر: ...».",
        "en": "“General default rules” automatically remove, with no manual setup: lines that are just a bare link, lines that are just an @username, “read more” style phrases, and “Source: …” lines.",
    },
    "fmtrule.defaults_enabled_msg": {
        "fa": "✅ قواعد پیش‌فرض عمومی (مثل حذف خط‌های «منبع:» و لینک‌های خام) برای کل فضای کاری فعال شد.",
        "ar": "✅ تم تفعيل القواعد الافتراضية العامة لكامل مساحة العمل.",
        "en": "✅ General default rules (e.g. stripping \"Source:\" lines and bare links) are now on for the whole workspace.",
    },
    "fmtrule.defaults_disabled_msg": {
        "fa": "⛔️ قواعد پیش‌فرض عمومی برای کل فضای کاری غیرفعال شد — فقط قواعد خودتون اعمال می‌شن.",
        "ar": "⛔️ تم تعطيل القواعد الافتراضية العامة — فقط قواعدك الخاصة ستُطبَّق.",
        "en": "⛔️ General default rules are now off — only your own rules apply.",
    },
    "fmtrule.toggle_button": {"fa": "🔁 فعال/غیرفعال", "ar": "🔁 تفعيل/تعطيل", "en": "🔁 Toggle"},
    "fmtrule.delete_button": {"fa": "🗑 حذف", "ar": "🗑 حذف", "en": "🗑 Delete"},
    "fmtrule.deleted": {"fa": "حذف شد ✅", "ar": "تم الحذف ✅", "en": "Deleted ✅"},
    "fmtrule.created": {"fa": "قاعده اضافه شد ✅ — از این پس روی همه محتوای این فضای کاری قبل از انتشار اعمال می‌شود.", "ar": "تمت إضافة القاعدة ✅ — ستُطبَّق من الآن على كل محتوى قبل النشر.", "en": "Rule added ✅ — it now applies to every piece of content in this workspace before publishing."},
    "fmtrule.pick_kind": {"fa": "نوع قاعده را انتخاب کنید:", "ar": "اختر نوع القاعدة:", "en": "Choose the rule type:"},
    "fmtrule.need_subscription": {
        "fa": "🔒 قواعد پاکسازی کپشن بخشی از امکانات پولی است — ابتدا از منوی «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 قواعد تنظيف النص ميزة مدفوعة — فعّل خطة أولاً من قائمة «💳 الاشتراك».",
        "en": "🔒 Caption cleanup rules are a paid feature — activate a plan first from “💳 Subscription”.",
    },
    "fmtrule.kind.CAPTION_LINE_REMOVAL": {"fa": "🗑 حذف خط حاوی عبارت (لینک/امضا/منبع)", "ar": "🗑 حذف السطر الذي يحتوي على عبارة (رابط/توقيع/مصدر)", "en": "🗑 Remove a line containing a phrase (link/signature/source)"},
    "fmtrule.kind.TITLE_PHRASE_STRIP": {"fa": "✂️ حذف عبارت خاص از تیتر", "ar": "✂️ إزالة عبارة معينة من العنوان", "en": "✂️ Strip a phrase from the title"},
    "fmtrule.kind.CONTINUATION_LINK_REMOVAL": {"fa": "🔗 حذف خط‌های «ادامه مطلب»/تبلیغاتی", "ar": "🔗 حذف أسطر «تابع القراءة»/الإعلانية", "en": "🔗 Remove “read more” / promo lines"},
    "fmtrule.kind.TITLE_EMOJI_RULE": {"fa": "😀 ایموجی خودکار برای تیتر", "ar": "😀 إيموجي تلقائي للعنوان", "en": "😀 Automatic title emoji"},
    "fmtrule.kind.REGEX_LINE_REMOVAL": {"fa": "🧮 حذف با الگوی Regex (پیشرفته)", "ar": "🧮 حذف بنمط Regex (متقدم)", "en": "🧮 Remove by regex pattern (advanced)"},
    "fmtrule.kind_example.CAPTION_LINE_REMOVAL": {
        "fa": "مثال: عبارت «منبع:» → خط «منبع: خبرگزاری فارس» کامل از کپشن حذف می‌شود.",
        "ar": "مثال: العبارة «المصدر:» ← يُحذف السطر «المصدر: وكالة الأنباء» بالكامل من النص.",
        "en": "Example: phrase “Source:” → a line like “Source: XYZ News” is removed entirely.",
    },
    "fmtrule.kind_example.TITLE_PHRASE_STRIP": {
        "fa": "مثال: عبارت «[فوری] » → تیتر «[فوری] زلزله تهران» می‌شود «زلزله تهران».",
        "ar": "مثال: العبارة «[عاجل] » ← يصبح العنوان «[عاجل] زلزال طهران» → «زلزال طهران».",
        "en": "Example: phrase “[URGENT] ” → title “[URGENT] Tehran quake” becomes “Tehran quake”.",
    },
    "fmtrule.kind_example.CONTINUATION_LINK_REMOVAL": {
        "fa": "مثال: عبارت «ادامه مطلب» → خط «ادامه مطلب در سایت ما» کامل حذف می‌شود.",
        "ar": "مثال: العبارة «تابع القراءة» ← يُحذف السطر «تابع القراءة في موقعنا» بالكامل.",
        "en": "Example: phrase “Read more” → a line like “Read more on our site” is removed entirely.",
    },
    "fmtrule.kind_example.TITLE_EMOJI_RULE": {
        "fa": "مثال: عبارت «زلزله» با ایموجی 🌍 → تیتر «زلزله تهران» می‌شود «🌍 زلزله تهران».",
        "ar": "مثال: العبارة «زلزال» مع إيموجي 🌍 ← يصبح العنوان «زلزال طهران» → «🌍 زلزال طهران».",
        "en": "Example: phrase “quake” with emoji 🌍 → title “Tehran quake” becomes “🌍 Tehran quake”.",
    },
    "fmtrule.kind_example.REGEX_LINE_REMOVAL": {
        "fa": "مثال: الگوی ^\\s*https?://\\S+\\s*$ هر خطی که فقط یک لینک خام باشد را حذف می‌کند.",
        "ar": "مثال: النمط ^\\s*https?://\\S+\\s*$ يحذف أي سطر يحتوي فقط على رابط خام.",
        "en": "Example: pattern ^\\s*https?://\\S+\\s*$ removes any line that's just a bare URL.",
    },
    "fmtrule.ask_phrase.CAPTION_LINE_REMOVAL": {
        "fa": "عبارتی که باید در آن خط باشد تا کل خط حذف شود را ارسال کنید (مثلاً لینک منبع یا امضای کانال دیگر):",
        "ar": "أرسل العبارة التي إن وُجدت في السطر يُحذف السطر بالكامل (مثلاً رابط المصدر أو توقيع قناة أخرى):",
        "en": "Send the phrase that, when found in a line, removes that whole line (e.g. a source link or another channel's signature):",
    },
    "fmtrule.ask_phrase.TITLE_PHRASE_STRIP": {
        "fa": "عبارتی که باید فقط از تیتر (خط اول) حذف شود را ارسال کنید:",
        "ar": "أرسل العبارة التي يجب حذفها من العنوان (السطر الأول) فقط:",
        "en": "Send the phrase to strip from the title (first line) only:",
    },
    "fmtrule.ask_phrase.CONTINUATION_LINK_REMOVAL": {
        "fa": "کلمه/عبارت کلیدی خط‌های «ادامه مطلب» یا تبلیغاتی که باید حذف شوند را ارسال کنید:",
        "ar": "أرسل الكلمة/العبارة المفتاحية لأسطر «تابع القراءة» أو الإعلانية التي يجب حذفها:",
        "en": "Send the keyword/phrase for “read more” or promo lines that should be removed:",
    },
    "fmtrule.ask_phrase.TITLE_EMOJI_RULE": {
        "fa": "عبارتی که وقتی در تیتر دیده شد باید ایموجی اضافه شود را ارسال کنید (مثلاً «فوری»):",
        "ar": "أرسل العبارة التي عند ظهورها في العنوان يُضاف الإيموجي (مثلاً «عاجل»):",
        "en": "Send the phrase that, when seen in the title, should trigger the emoji (e.g. “Breaking”):",
    },
    "fmtrule.ask_match_type": {"fa": "این عبارت چطور بررسی شود؟", "ar": "كيف يجب التحقق من هذه العبارة؟", "en": "How should this phrase be matched?"},
    "fmtrule.match_exact": {"fa": "برابر دقیق کل خط", "ar": "مطابقة تامة للسطر", "en": "Exact whole-line match"},
    "fmtrule.match_contains": {"fa": "شامل این عبارت باشد", "ar": "يحتوي على هذه العبارة", "en": "Line contains this phrase"},
    "fmtrule.ask_emoji": {"fa": "حالا ایموجی مورد نظر را ارسال کنید (مثلاً 🔴):", "ar": "الآن أرسل الإيموجي المطلوب (مثلاً 🔴):", "en": "Now send the emoji to use (e.g. 🔴):"},
    "fmtrule.ask_emoji_match": {"fa": "تیتر چطور بررسی شود؟", "ar": "كيف يجب التحقق من العنوان؟", "en": "How should the title be matched?"},
    "fmtrule.emoji_match_starts_with": {"fa": "تیتر با این عبارت شروع شود", "ar": "العنوان يبدأ بهذه العبارة", "en": "Title starts with this phrase"},
    "fmtrule.emoji_match_contains": {"fa": "تیتر شامل این عبارت باشد", "ar": "العنوان يحتوي على هذه العبارة", "en": "Title contains this phrase"},
    "fmtrule.ask_priority": {
        "fa": "اولویت این قاعده را به‌صورت عدد ارسال کنید (وقتی چند قاعده هم‌زمان مطابقت داشت، بالاترین اولویت برنده است). برای پیش‌فرض (۰) `-` بفرستید:",
        "ar": "أرسل أولوية هذه القاعدة كرقم (عند تطابق عدة قواعد فتفوز الأعلى أولوية). أرسل `-` للافتراضي (٠):",
        "en": "Send this rule's priority as a number (when several rules match, the highest priority wins). Send `-` for the default (0):",
    },
    "fmtrule.invalid_priority": {"fa": "لطفاً یک عدد صحیح یا `-` ارسال کنید.", "ar": "يرجى إرسال رقم صحيح أو `-`.", "en": "Please send a whole number or `-`."},
    "fmtrule.ask_pattern": {
        "fa": "الگوی Regex را ارسال کنید — هر خطی که با این الگو مطابقت داشته باشد حذف می‌شود (پیشرفته؛ اگر مطمئن نیستید از گزینه‌های دیگر استفاده کنید):",
        "ar": "أرسل نمط Regex — أي سطر يطابق هذا النمط سيُحذف (متقدم؛ إذا لم تكن متأكدًا استخدم خيارًا آخر):",
        "en": "Send a regex pattern — any line matching it will be removed (advanced; use another option if unsure):",
    },
    "fmtrule.invalid_pattern": {"fa": "این الگوی Regex نامعتبر است، دوباره ارسال کنید:", "ar": "نمط Regex غير صالح، أرسله مجددًا:", "en": "That regex pattern is invalid, send it again:"},

    # --- watermark / logo (section 36, ported from Bot B's logo_utils.py) ---
    "wm.no_logo": {
        "fa": "هنوز لوگویی برای واترمارک تنظیم نشده. با «آپلود لوگو» یک تصویر (ترجیحاً PNG با پس‌زمینه شفاف) ارسال کنید تا روی همه عکس‌های منتشرشده اضافه شود.",
        "ar": "لم يتم ضبط شعار للعلامة المائية بعد. اضغط «رفع الشعار» وأرسل صورة (يفضل PNG بخلفية شفافة) لإضافتها على كل الصور المنشورة.",
        "en": "No watermark logo set yet. Tap “Upload logo” and send an image (ideally a transparent-background PNG) to overlay it on every published photo.",
    },
    "wm.status": {
        "fa": "🖼 واترمارک: {state}\nموقعیت: {position}",
        "ar": "🖼 العلامة المائية: {state}\nالموضع: {position}",
        "en": "🖼 Watermark: {state}\nPosition: {position}",
    },
    "wm.upload_button": {"fa": "📤 آپلود/تغییر لوگو", "ar": "📤 رفع/تغيير الشعار", "en": "📤 Upload/change logo"},
    "wm.ask_logo": {
        "fa": "تصویر لوگو را حتماً به‌صورت فایل (نه عکس) و فقط با فرمت PNG ارسال کنید. این لوگو روی گوشه‌ی هر عکسی که منتشر می‌کنید اضافه خواهد شد:",
        "ar": "أرسل صورة الشعار كملف (وليس كصورة) وبصيغة PNG فقط. سيُضاف هذا الشعار في زاوية كل صورة تنشرها:",
        "en": "Send the logo image as a FILE (not a photo), PNG only. It will be overlaid on a corner of every photo you publish:",
    },
    "wm.invalid_logo": {"fa": "لطفاً لوگو را به‌صورت فایل PNG (نه عکس) ارسال کنید:", "ar": "يرجى إرسال الشعار كملف PNG (وليس كصورة):", "en": "Please send the logo as a PNG file (not a photo):"},
    "wm.current_logo_caption": {"fa": "لوگوی فعلی همین است:", "ar": "هذا هو الشعار الحالي:", "en": "This is the current logo:"},
    "wm.enable_button": {"fa": "✅ فعال‌سازی واترمارک", "ar": "✅ تفعيل العلامة المائية", "en": "✅ Enable watermark"},
    "wm.disable_button": {"fa": "⛔️ غیرفعال‌سازی واترمارک", "ar": "⛔️ تعطيل العلامة المائية", "en": "⛔️ Disable watermark"},
    "wm.set_done": {"fa": "✅ انجام شد.", "ar": "✅ تم.", "en": "✅ Done."},
    "wm.no_logo_default": {
        "fa": "🖼 واترمارک پیش‌فرض (لوگوی اخبار فارسی) روی این کانال فعال است — پایین‌راست هر عکس منتشرشده اضافه می‌شود.",
        "ar": "🖼 العلامة المائية الافتراضية مُفعّلة لهذه القناة — تُضاف أسفل يمين كل صورة تُنشر.",
        "en": "🖼 The default watermark is active for this channel — added to the bottom-right of every published photo.",
    },
    "wm.disable_default_button": {"fa": "❌ حذف واترمارک پیش‌فرض", "ar": "❌ إزالة العلامة المائية الافتراضية", "en": "❌ Remove default watermark"},
    "wm.enable_default_button": {"fa": "✅ فعال‌سازی واترمارک پیش‌فرض", "ar": "✅ تفعيل العلامة المائية الافتراضية", "en": "✅ Enable default watermark"},
    "wm.need_subscription": {
        "fa": "🔒 واترمارک بخشی از امکانات پولی است — ابتدا از منوی «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 العلامة المائية ميزة مدفوعة — فعّل خطة أولاً من قائمة «💳 الاشتراك».",
        "en": "🔒 Watermarking is a paid feature — activate a plan first from “💳 Subscription”.",
    },
    "wm.pos.tl": {"fa": "↖️ بالا‌چپ", "ar": "↖️ أعلى اليسار", "en": "↖️ Top-left"},
    "wm.pos.tr": {"fa": "↗️ بالا‌راست", "ar": "↗️ أعلى اليمين", "en": "↗️ Top-right"},
    "wm.pos.bl": {"fa": "↙️ پایین‌چپ", "ar": "↙️ أسفل اليسار", "en": "↙️ Bottom-left"},
    "wm.pos.br": {"fa": "↘️ پایین‌راست", "ar": "↘️ أسفل اليمين", "en": "↘️ Bottom-right"},
    "wm.pos.center": {"fa": "⏺ وسط", "ar": "⏺ الوسط", "en": "⏺ Center"},

    # --- queue / reports ---
    "queue.empty": {"fa": "صف انتشار خالی است.", "ar": "قائمة النشر فارغة.", "en": "The publish queue is empty."},
    "queue.title": {"fa": "📋 صف انتشار (۲۰ مورد اخیر):", "ar": "📋 قائمة النشر (آخر ٢٠ عنصرًا):", "en": "📋 Publish queue (last 20):"},
    "reports.title": {"fa": "📊 گزارش انتشار:", "ar": "📊 تقرير النشر:", "en": "📊 Publishing report:"},
    "reports.no_data": {"fa": "هنوز داده‌ای موجود نیست.", "ar": "لا توجد بيانات بعد.", "en": "No data yet."},
    "reports.need_subscription": {
        "fa": "🔒 این بخش بخشی از امکانات پولی است — ابتدا از منوی «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 هذا القسم ميزة مدفوعة — فعّل خطة أولاً من قائمة «💳 الاشتراك».",
        "en": "🔒 This section is a paid feature — activate a plan first from “💳 Subscription”.",
    },
    "pubmsg.open_list_button": {"fa": "🗂 آخرین پیام‌های منتشرشده", "ar": "🗂 آخر الرسائل المنشورة", "en": "🗂 Recently published messages"},
    "pubmsg.list_title": {"fa": "🗂 آخرین پیام‌های منتشرشده (۲۰ مورد اخیر):", "ar": "🗂 آخر الرسائل المنشورة (آخر ٢٠ عنصرًا):", "en": "🗂 Recently published messages (last 20):"},
    "pubmsg.empty": {"fa": "هنوز هیچ پیامی منتشر نشده است.", "ar": "لم يتم نشر أي رسالة بعد.", "en": "No messages have been published yet."},
    "pubmsg.no_text": {"fa": "(بدون متن)", "ar": "(بدون نص)", "en": "(no text)"},
    "pubmsg.edit_button": {"fa": "✏️ ویرایش", "ar": "✏️ تعديل", "en": "✏️ Edit"},
    "pubmsg.delete_button": {"fa": "🗑 حذف", "ar": "🗑 حذف", "en": "🗑 Delete"},
    "pubmsg.bulk_delete_button": {"fa": "🗑 حذف انتخاب‌شده‌ها ({count})", "ar": "🗑 حذف المحدد ({count})", "en": "🗑 Delete selected ({count})"},
    "pubmsg.not_found": {"fa": "این پیام دیگر در دسترس نیست.", "ar": "هذه الرسالة لم تعد متوفرة.", "en": "This message is no longer available."},
    "pubmsg.ask_new_text": {"fa": "متن/کپشن جدید را ارسال کنید:", "ar": "أرسل النص/التعليق الجديد:", "en": "Send the new text/caption:"},
    "pubmsg.edit_success": {"fa": "✅ پیام با موفقیت ویرایش شد.", "ar": "✅ تم تعديل الرسالة بنجاح.", "en": "✅ Message edited successfully."},
    "pubmsg.edit_failed": {"fa": "⚠️ ویرایش پیام ناموفق بود: {error}", "ar": "⚠️ فشل تعديل الرسالة: {error}", "en": "⚠️ Editing the message failed: {error}"},
    "pubmsg.confirm_delete_one": {"fa": "این پیام از کانال حذف شود؟", "ar": "هل تريد حذف هذه الرسالة من القناة؟", "en": "Delete this message from the channel?"},
    "pubmsg.deleted_one": {"fa": "🗑 پیام حذف شد.", "ar": "🗑 تم حذف الرسالة.", "en": "🗑 Message deleted."},
    "pubmsg.deleted_one_partial": {"fa": "🗑 از فهرست حذف شد (ممکن است از قبل از کانال حذف شده باشد).", "ar": "🗑 أُزيلت من القائمة (قد تكون محذوفة من القناة مسبقًا).", "en": "🗑 Removed from the list (it may already have been gone from the channel)."},
    "pubmsg.nothing_selected": {"fa": "ابتدا حداقل یک مورد را انتخاب کنید.", "ar": "اختر عنصرًا واحدًا على الأقل أولاً.", "en": "Select at least one item first."},
    "pubmsg.confirm_delete_bulk": {"fa": "{count} پیام انتخاب‌شده حذف شوند؟", "ar": "هل تريد حذف {count} رسالة محددة؟", "en": "Delete the {count} selected messages?"},
    "pubmsg.bulk_deleted": {"fa": "🗑 {ok} از {total} پیام حذف شد.", "ar": "🗑 تم حذف {ok} من {total} رسالة.", "en": "🗑 Deleted {ok} of {total} messages."},

    # --- "گزارش پیشرفته": time-range + per-admin filter ---
    "pubmsg.report_button": {"fa": "🔎 گزارش پیشرفته (بازه زمانی / ادمین)", "ar": "🔎 تقرير متقدم (فترة زمنية / مسؤول)", "en": "🔎 Advanced report (time range / admin)"},
    "pubmsg.report_title": {"fa": "🔎 گزارش پیشرفته پیام‌های منتشرشده — فیلترها را تنظیم کنید:", "ar": "🔎 تقرير متقدم للرسائل المنشورة — اضبط الفلاتر:", "en": "🔎 Advanced published-messages report — set your filters:"},
    "pubmsg.report_range_label": {"fa": "📅 بازه زمانی: {value}", "ar": "📅 الفترة الزمنية: {value}", "en": "📅 Time range: {value}"},
    "pubmsg.report_sender_label": {"fa": "👤 ادمین: {value}", "ar": "👤 المسؤول: {value}", "en": "👤 Admin: {value}"},
    "pubmsg.report_show_button": {"fa": "🔍 نمایش نتایج", "ar": "🔍 عرض النتائج", "en": "🔍 Show results"},
    "pubmsg.report_reset_button": {"fa": "♻️ پاک‌کردن فیلترها", "ar": "♻️ مسح الفلاتر", "en": "♻️ Clear filters"},
    "pubmsg.report_pick_range": {"fa": "بازه زمانی را انتخاب کنید:", "ar": "اختر الفترة الزمنية:", "en": "Pick a time range:"},
    "pubmsg.report_pick_sender": {"fa": "ادمین را انتخاب کنید:", "ar": "اختر المسؤول:", "en": "Pick an admin:"},
    "pubmsg.report_no_senders": {"fa": "هنوز هیچ پیامی با فرستنده‌ی مشخص ثبت نشده است.", "ar": "لم يتم تسجيل أي رسالة بمرسل محدد بعد.", "en": "No message with a known sender has been recorded yet."},
    "pubmsg.report_empty": {"fa": "با این فیلترها هیچ پیامی یافت نشد.", "ar": "لم يتم العثور على أي رسالة بهذه الفلاتر.", "en": "No messages matched these filters."},
    "pubmsg.report_result_title": {"fa": "🔎 نتایج ({count} مورد):", "ar": "🔎 النتائج ({count} عنصرًا):", "en": "🔎 Results ({count} items):"},
    "pubmsg.back_to_filters_button": {"fa": "🔙 بازگشت به فیلترها", "ar": "🔙 العودة إلى الفلاتر", "en": "🔙 Back to filters"},
    "pubmsg.sender_all": {"fa": "همه ادمین‌ها", "ar": "كل المسؤولين", "en": "All admins"},
    "pubmsg.unknown_sender": {"fa": "نامشخص", "ar": "غير معروف", "en": "Unknown"},
    "pubmsg.range.today": {"fa": "امروز", "ar": "اليوم", "en": "Today"},
    "pubmsg.range.yesterday": {"fa": "دیروز", "ar": "أمس", "en": "Yesterday"},
    "pubmsg.range.last7": {"fa": "۷ روز اخیر", "ar": "آخر ٧ أيام", "en": "Last 7 days"},
    "pubmsg.range.last30": {"fa": "۳۰ روز اخیر", "ar": "آخر ٣٠ يومًا", "en": "Last 30 days"},
    "pubmsg.range.all": {"fa": "همه (بدون محدودیت)", "ar": "الكل (بدون تحديد)", "en": "All (no limit)"},

    "job_status.PENDING": {"fa": "در انتظار", "ar": "قيد الانتظار", "en": "Pending"},
    "job_status.PROCESSING": {"fa": "در حال پردازش", "ar": "قيد المعالجة", "en": "Processing"},
    "job_status.PUBLISHED": {"fa": "منتشرشده", "ar": "تم النشر", "en": "Published"},
    "job_status.FAILED": {"fa": "ناموفق", "ar": "فشل", "en": "Failed"},
    "job_status.RETRYING": {"fa": "در حال تلاش مجدد", "ar": "إعادة المحاولة", "en": "Retrying"},
    "job_status.DEAD": {"fa": "متوقف‌شده", "ar": "متوقف نهائيًا", "en": "Halted"},
    "schedule_mode.IMMEDIATE": {"fa": "فوری", "ar": "فوري", "en": "Immediate"},
    "schedule_mode.SCHEDULED": {"fa": "زمان‌بندی‌شده", "ar": "مجدول", "en": "Scheduled"},
    "schedule_mode.RECURRING": {"fa": "تکرارشونده", "ar": "متكرر", "en": "Recurring"},
    "schedule_mode.MANUAL_APPROVAL": {"fa": "نیازمند تأیید دستی", "ar": "يتطلب موافقة يدوية", "en": "Needs manual approval"},

    # --- admins (workspace members) ---
    "admins.list_title": {"fa": "👥 ادمین‌های ربات:", "ar": "👥 مشرفو البوت:", "en": "👥 Bot admins:"},
    "admins.add_button": {"fa": "➕ افزودن ادمین", "ar": "➕ إضافة مشرف", "en": "➕ Add admin"},
    "admins.ask_username": {
        "fa": "یوزرنیم تلگرام کاربر مورد نظر را ارسال کنید (مثلاً @username) — کاربر باید قبلاً حداقل یک‌بار ربات را استارت کرده باشد:",
        "ar": "أرسل اسم مستخدم تيليجرام (مثل @username) — يجب أن يكون المستخدم قد بدأ البوت من قبل:",
        "en": "Send the target user's Telegram username (e.g. @username) — they must have started this bot at least once before:",
    },
    "admins.username_not_found": {
        "fa": "کاربری با یوزرنیم @{username} پیدا نشد. مطمئن شوید یوزرنیم درست است و این فرد قبلاً حداقل یک‌بار ربات را استارت کرده باشد، بعد دوباره ارسال کنید:",
        "ar": "لم يتم العثور على مستخدم باسم @{username}. تأكد من صحة اسم المستخدم وأنه بدأ البوت من قبل، ثم أعد الإرسال:",
        "en": "No user found with username @{username}. Make sure it's correct and that they've started this bot at least once, then send it again:",
    },
    "admins.pick_role": {"fa": "نقش کاربر را انتخاب کنید:", "ar": "اختر دور المستخدم:", "en": "Pick the user's role:"},
    "admins.added": {"fa": "✅ کاربر با نقش «{role}» به فضای کاری اضافه شد.", "ar": "✅ تمت إضافة المستخدم بدور «{role}» إلى مساحة العمل.", "en": "✅ User added to the Workspace with role “{role}”."},

    # --- subscription / plans / payments ---
    "sub.current": {
        "fa": "اشتراک فعلی: {plan} (تا {expires})\n\n",
        "ar": "الاشتراك الحالي: {plan} (حتى {expires})\n\n",
        "en": "Current subscription: {plan} (until {expires})\n\n",
    },
    "sub.none_active": {"fa": "شما در حال حاضر اشتراک فعالی ندارید.\n\n", "ar": "ليس لديك اشتراك مفعّل حاليًا.\n\n", "en": "You don't have an active subscription right now.\n\n"},
    "sub.pick_plan": {"fa": "یکی از پلن‌ها را انتخاب کنید:", "ar": "اختر إحدى الخطط:", "en": "Choose a plan:"},
    "sub.price_tbd": {"fa": "قیمت به‌زودی اعلام می‌شود", "ar": "السعر سيُعلن قريبًا", "en": "price TBD"},
    "sub.price_free": {"fa": "رایگان", "ar": "مجاني", "en": "Free"},
    "sub.pick_payment_method": {"fa": "روش پرداخت را انتخاب کنید:", "ar": "اختر طريقة الدفع:", "en": "Choose a payment method:"},
    "sub.method_card": {"fa": "🏦 کارت به کارت", "ar": "🏦 تحويل بطاقة إلى بطاقة", "en": "🏦 Card-to-card transfer"},
    "sub.method_card_auto": {"fa": "🏦 کارت به کارت (خودکار)", "ar": "🏦 تحويل بطاقة إلى بطاقة (تلقائي)", "en": "🏦 Card-to-card (automatic)"},
    "sub.method_manual": {"fa": "📝 درخواست دستی", "ar": "📝 طلب يدوي", "en": "📝 Manual request"},
    "sub.method_free": {"fa": "🎁 فعال‌سازی رایگان", "ar": "🎁 تفعيل مجاني", "en": "🎁 Free activation"},
    "sub.card_to_card_redirect": {
        "fa": "برای تکمیل پرداخت به این آدرس بروید و مبلغ دقیق نمایش‌داده‌شده را واریز کنید — تایید کاملاً خودکار است، نیازی به ارسال رسید نیست:\n{url}",
        "ar": "لإتمام الدفع، انتقل إلى هذا الرابط وحوّل المبلغ الدقيق المعروض — التأكيد تلقائي بالكامل، لا حاجة لإرسال إيصال:\n{url}",
        "en": "To pay, go to this link and transfer the exact amount shown — confirmation is fully automatic, no receipt needed:\n{url}",
    },
    "sub.card_to_card_unavailable": {
        "fa": "⚠️ در حال حاضر امکان ایجاد پرداخت کارت‌به‌کارت وجود ندارد. لطفاً کمی بعد دوباره امتحان کنید یا با پشتیبانی تماس بگیرید.",
        "ar": "⚠️ لا يمكن حاليًا إنشاء دفع بطاقة إلى بطاقة. يرجى المحاولة لاحقًا أو التواصل مع الدعم.",
        "en": "⚠️ Card-to-card payment can't be created right now. Please try again shortly or contact support.",
    },
    "sub.free_submitted": {
        "fa": "🎁 درخواست فعال‌سازی رایگان ثبت شد و در انتظار تأیید ادمین است.",
        "ar": "🎁 تم تسجيل طلب التفعيل المجاني وهو بانتظار موافقة المشرف.",
        "en": "🎁 Your free-activation request was submitted and is pending admin approval.",
    },
    "sub.free_trial_activated": {
        "fa": "🎉 اشتراک رایگان شما فعال شد! تا {expires} به تمام امکانات دسترسی دارید.",
        "ar": "🎉 تم تفعيل اشتراكك المجاني! لديك وصول لجميع الميزات حتى {expires}.",
        "en": "🎉 Your free trial is active! Full access until {expires}.",
    },
    "sub.free_trial_already_used": {
        "fa": "⚠️ شما قبلاً از اشتراک رایگان استفاده کرده‌اید. برای ادامه، یکی از پلن‌های دیگر را انتخاب کنید.",
        "ar": "⚠️ لقد استخدمت الفترة التجريبية المجانية من قبل. اختر خطة أخرى للمتابعة.",
        "en": "⚠️ You've already used your free trial. Pick another plan to continue.",
    },
    "sub.plan_capacity_reached": {
        "fa": "⚠️ ظرفیت این پلن در حال حاضر تکمیل است. لطفاً پلن دیگری را امتحان کنید یا کمی بعد دوباره تلاش کنید.",
        "ar": "⚠️ سعة هذه الخطة ممتلئة حاليًا. جرّب خطة أخرى أو حاول مرة أخرى لاحقًا.",
        "en": "⚠️ This plan is currently at full capacity. Try another plan, or try again later.",
    },
    "sub.coordination_ask_details": {
        "fa": "درخواست خود را با جزئیات بنویسید (مثلاً نوع نیاز، مدت موردنظر، توضیحات) تا برای ادمین ارسال شود:",
        "ar": "اكتب طلبك بالتفصيل (نوع الحاجة، المدة المطلوبة، ملاحظات) ليتم إرساله إلى المشرف:",
        "en": "Describe your request in detail (what you need, desired duration, notes) so it can be sent to the admin:",
    },
    "sub.coordination_submitted": {
        "fa": "✅ درخواست شما برای ادمین ارسال شد. پس از بررسی، نتیجه به شما اطلاع داده می‌شود.",
        "ar": "✅ تم إرسال طلبك إلى المشرف. سيتم إعلامك بالنتيجة بعد المراجعة.",
        "en": "✅ Your request was sent to the admin. You'll be notified once it's reviewed.",
    },

    # --- settings ---
    "settings.title": {"fa": "⚙️ تنظیمات فضای کاری:", "ar": "⚙️ إعدادات مساحة العمل:", "en": "⚙️ Workspace settings:"},
    "settings.enable_rubika": {"fa": "🟢 فعال‌سازی ماژول ارتباط با روبیکا", "ar": "🟢 تفعيل وحدة الربط بروبيكا", "en": "🟢 Enable Rubika-connection module"},
    "settings.disable_rubika": {"fa": "🔴 غیرفعال‌سازی ماژول ارتباط با روبیکا", "ar": "🔴 تعطيل وحدة الربط بروبيكا", "en": "🔴 Disable Rubika-connection module"},
    "settings.enable_bale": {"fa": "🟢 فعال‌سازی ماژول ارتباط با بله", "ar": "🟢 تفعيل وحدة الربط ببله", "en": "🟢 Enable Bale-connection module"},
    "settings.disable_bale": {"fa": "🔴 غیرفعال‌سازی ماژول ارتباط با بله", "ar": "🔴 تعطيل وحدة الربط ببله", "en": "🔴 Disable Bale-connection module"},
    "settings.enable_eitaa": {"fa": "🟢 فعال‌سازی ماژول ارتباط با ایتا", "ar": "🟢 تفعيل وحدة الربط بإيتا", "en": "🟢 Enable Eitaa-connection module"},
    "settings.disable_eitaa": {"fa": "🔴 غیرفعال‌سازی ماژول ارتباط با ایتا", "ar": "🔴 تعطيل وحدة الربط بإيتا", "en": "🔴 Disable Eitaa-connection module"},
    "settings.enable_soroush": {"fa": "🟢 فعال‌سازی ماژول ارتباط با سروش پلاس", "ar": "🟢 تفعيل وحدة الربط بسروش بلس", "en": "🟢 Enable Soroush Plus-connection module"},
    "settings.disable_soroush": {"fa": "🔴 غیرفعال‌سازی ماژول ارتباط با سروش پلاس", "ar": "🔴 تعطيل وحدة الربط بسروش بلس", "en": "🔴 Disable Soroush Plus-connection module"},
    "settings.enable_igap": {"fa": "🟢 فعال‌سازی ماژول ارتباط با آیگپ", "ar": "🟢 تفعيل وحدة الربط بآيگپ", "en": "🟢 Enable iGap-connection module"},
    "settings.disable_igap": {"fa": "🔴 غیرفعال‌سازی ماژول ارتباط با آیگپ", "ar": "🔴 تعطيل وحدة الربط بآيگپ", "en": "🔴 Disable iGap-connection module"},
    "settings.pick_language": {"fa": "زبان ربات را انتخاب کنید:", "ar": "اختر لغة البوت:", "en": "Choose the bot's language:"},
    "settings.language_changed": {"fa": "✅ زبان با موفقیت تغییر کرد.", "ar": "✅ تم تغيير اللغة بنجاح.", "en": "✅ Language changed successfully."},

    # --- internal messengers (Rubika/Bale/Eitaa module on/off) ---
    "intmsg.title": {"fa": "🔄 پیام‌رسان‌های داخلی", "ar": "🔄 المراسلون الداخليون", "en": "🔄 Internal messengers"},
    "intmsg.explainer": {
        "fa": "هر کدام از این ماژول‌ها را روشن کنید تا از «📢 مدیریت کانال‌ها» بتوانید کانال‌های خودتان را به همان پیام‌رسان وصل کنید. روشن/خاموش کردن اینجا خودش هیچ کانالی را متصل نمی‌کند.",
        "ar": "فعّل أيًا من هذه الوحدات لتتمكن من ربط قنواتك بنفس المراسل من «📢 إدارة القنوات». التفعيل هنا وحده لا يربط أي قناة.",
        "en": "Turn any of these modules on to be able to link your own channels to that messenger from “📢 Manage channels”. Toggling here alone doesn't link any channel.",
    },
    "intmsg.need_subscription": {
        "fa": "🔒 این بخش نیاز به اشتراک فعال دارد — ابتدا از «💳 اشتراک» یک پلن فعال کنید.",
        "ar": "🔒 هذا القسم يتطلب اشتراكًا فعالًا — فعّل خطة أولاً من «💳 الاشتراك».",
        "en": "🔒 This section needs an active subscription — activate a plan first from “💳 Subscription”.",
    },
    "settings.rename_workspace_button": {"fa": "✏️ تغییر نام فضای کاری", "ar": "✏️ تغيير اسم مساحة العمل", "en": "✏️ Rename workspace"},
    "settings.rename_workspace_prompt": {
        "fa": "نام جدید فضای کاری را ارسال کنید:",
        "ar": "أرسل الاسم الجديد لمساحة العمل:",
        "en": "Send the new workspace name:",
    },
    "settings.rename_workspace_done": {
        "fa": "✅ نام فضای کاری به «{name}» تغییر کرد.",
        "ar": "✅ تم تغيير اسم مساحة العمل إلى «{name}»",
        "en": "✅ Workspace renamed to “{name}”.",
    },

    # --- rubika per-channel link (bot/handlers/channel_settings.py's chrub:* screen) ---
    "rubika.wizard.test_message": {
        "fa": "✅ پیام آزمایشی از دستیار مدیر — در حال راه‌اندازی این مقصد.",
        "ar": "✅ رسالة اختبار من دستیار مدیر — جارٍ إعداد هذه الوجهة.",
        "en": "✅ Test message from Dastyar Platform — setting up this destination.",
    },

    # --- platform admin (top-level) ---
    "padmin.access_denied": {
        "fa": "⛔️ شما به پنل مدیریت پلتفرم دسترسی ندارید.",
        "ar": "⛔️ ليس لديك صلاحية الوصول إلى لوحة إدارة المنصة.",
        "en": "⛔️ You don't have access to the Platform Administration panel.",
    },
    "padmin.title": {"fa": "🛡 مدیریت پلتفرم", "ar": "🛡 إدارة المنصة", "en": "🛡 Platform Administration"},

    # --- platform admin: main menu ---
    "padmin.menu.dashboard": {"fa": "📊 داشبورد", "ar": "📊 لوحة المعلومات", "en": "📊 Dashboard"},
    "padmin.menu.users": {"fa": "👤 کاربران", "ar": "👤 المستخدمون", "en": "👤 Users"},
    "padmin.menu.payments": {"fa": "💳 پرداخت‌های در انتظار", "ar": "💳 المدفوعات قيد المراجعة", "en": "💳 Pending payments"},
    "padmin.menu.plans": {"fa": "💠 پلن‌های اشتراک", "ar": "💠 خطط الاشتراك", "en": "💠 Subscription plans"},
    "padmin.menu.force_sub": {"fa": "🔒 عضویت اجباری", "ar": "🔒 الاشتراك الإلزامي", "en": "🔒 Mandatory membership"},
    "padmin.menu.modules": {"fa": "🧩 ماژول‌ها و قابلیت‌ها", "ar": "🧩 الوحدات والميزات", "en": "🧩 Modules & features"},
    "padmin.menu.monitoring": {"fa": "📡 مانیتورینگ", "ar": "📡 المراقبة", "en": "📡 Monitoring"},
    "padmin.menu.admins": {"fa": "🛡 مدیران پلتفرم", "ar": "🛡 مديرو المنصة", "en": "🛡 Platform admins"},
    "padmin.menu.bot_status": {"fa": "🚦 وضعیت ربات", "ar": "🚦 حالة البوت", "en": "🚦 Bot status"},

    # --- platform admin: dashboard / monitoring ---
    "padmin.dashboard_title": {"fa": "📊 داشبورد پلتفرم", "ar": "📊 لوحة معلومات المنصة", "en": "📊 Platform Dashboard"},
    "padmin.dashboard_body": {
        "fa": (
            "👤 کاربران: {users_total} (فعال {users_active}، غیرفعال {users_inactive}، معلق {users_suspended})\n"
            "💳 دارای اشتراک: {users_subscribed}\n"
            "⏰ نزدیک به انقضا: {near_expiry} | منقضی‌شده: {expired}\n"
            "🧾 پرداخت‌ها: {payments_total} (در انتظار: {payments_pending})\n"
            "🗂 فضاهای کاری: {workspaces_total} | کانال‌ها: {workspaces_channels}\n"
            "🔁 انتشارها: {publications} | خطاهای اخیر: {recent_errors}\n"
        ),
        "ar": (
            "👤 المستخدمون: {users_total} (نشط {users_active}، غير نشط {users_inactive}، معلّق {users_suspended})\n"
            "💳 لديهم اشتراك: {users_subscribed}\n"
            "⏰ قريب من الانتهاء: {near_expiry} | منتهي: {expired}\n"
            "🧾 المدفوعات: {payments_total} (قيد المراجعة: {payments_pending})\n"
            "🗂 مساحات العمل: {workspaces_total} | القنوات: {workspaces_channels}\n"
            "🔁 المنشورات: {publications} | الأخطاء الأخيرة: {recent_errors}\n"
        ),
        "en": (
            "👤 Users: {users_total} (active {users_active}, inactive {users_inactive}, suspended {users_suspended})\n"
            "💳 With a subscription: {users_subscribed}\n"
            "⏰ Near expiry: {near_expiry} | Expired: {expired}\n"
            "🧾 Payments: {payments_total} (pending: {payments_pending})\n"
            "🗂 Workspaces: {workspaces_total} | Channels: {workspaces_channels}\n"
            "🔁 Publications: {publications} | Recent errors: {recent_errors}\n"
        ),
    },
    "padmin.monitoring_title": {"fa": "📡 مانیتورینگ", "ar": "📡 المراقبة", "en": "📡 Monitoring"},
    "padmin.monitoring_body": {
        "fa": "پایگاه‌داده: {database}\nRedis: {redis}\nصف‌ها: {queues}\n",
        "ar": "قاعدة البيانات: {database}\nRedis: {redis}\nقوائم الانتظار: {queues}\n",
        "en": "Database: {database}\nRedis: {redis}\nQueues: {queues}\n",
    },
    "padmin.monitoring_menu_title": {"fa": "📡 مانیتورینگ — یک بخش را انتخاب کنید:", "ar": "📡 المراقبة — اختر قسمًا:", "en": "📡 Monitoring — pick a section:"},
    "padmin.monitor_users_button": {"fa": "👥 فعالیت کاربران", "ar": "👥 نشاط المستخدمين", "en": "👥 User activity"},
    "padmin.monitor_status_button": {"fa": "🤖 وضعیت کلی ربات", "ar": "🤖 الحالة العامة للبوت", "en": "🤖 Overall bot status"},
    "padmin.monitor_disk_button": {"fa": "💾 منابع سرور", "ar": "💾 موارد الخادم", "en": "💾 Server resources"},
    "padmin.monitor_users_title": {"fa": "👥 فعالیت کاربران", "ar": "👥 نشاط المستخدمين", "en": "👥 User activity"},
    "padmin.monitor_users_body": {
        "fa": "کاربران جدید: {new_users_24h} (۲۴ ساعت اخیر) / {new_users_7d} (۷ روز اخیر)\nفضاهای کاری جدید: {new_workspaces_24h} (۲۴ ساعت اخیر) / {new_workspaces_7d} (۷ روز اخیر)\nپرداخت‌های ۲۴ ساعت اخیر: {payments_24h}\nانتشار موفق در ۲۴ ساعت اخیر: {publications_24h}\n\n<b>آخرین فعالیت‌ها:</b>\n{feed}",
        "ar": "مستخدمون جدد: {new_users_24h} (٢٤ ساعة) / {new_users_7d} (٧ أيام)\nمساحات عمل جديدة: {new_workspaces_24h} (٢٤ ساعة) / {new_workspaces_7d} (٧ أيام)\nمدفوعات آخر ٢٤ ساعة: {payments_24h}\nمنشورات ناجحة آخر ٢٤ ساعة: {publications_24h}\n\n<b>آخر الأنشطة:</b>\n{feed}",
        "en": "New users: {new_users_24h} (last 24h) / {new_users_7d} (last 7d)\nNew workspaces: {new_workspaces_24h} (last 24h) / {new_workspaces_7d} (last 7d)\nPayments in last 24h: {payments_24h}\nSuccessful publishes in last 24h: {publications_24h}\n\n<b>Recent activity:</b>\n{feed}",
    },
    "padmin.monitor_no_activity": {"fa": "هنوز فعالیتی ثبت نشده.", "ar": "لم يُسجَّل أي نشاط بعد.", "en": "No activity recorded yet."},
    "padmin.monitor_status_title": {"fa": "🤖 وضعیت کلی ربات", "ar": "🤖 الحالة العامة للبوت", "en": "🤖 Overall bot status"},
    "padmin.monitor_status_body": {
        "fa": "پایگاه‌داده: {database}\nRedis: {redis}\nصف‌ها: {queues}\n\n<b>خطاهای اخیر:</b>\n{recent_errors}\n\n<b>انتشارهای ناموفق اخیر:</b>\n{recent_failed_jobs}",
        "ar": "قاعدة البيانات: {database}\nRedis: {redis}\nقوائم الانتظار: {queues}\n\n<b>الأخطاء الأخيرة:</b>\n{recent_errors}\n\n<b>المنشورات الفاشلة الأخيرة:</b>\n{recent_failed_jobs}",
        "en": "Database: {database}\nRedis: {redis}\nQueues: {queues}\n\n<b>Recent errors:</b>\n{recent_errors}\n\n<b>Recent failed publishes:</b>\n{recent_failed_jobs}",
    },
    "padmin.monitor_no_errors": {"fa": "هیچ خطایی ثبت نشده ✅", "ar": "لم يُسجَّل أي خطأ ✅", "en": "No errors recorded ✅"},
    "padmin.monitor_no_failed_jobs": {"fa": "هیچ انتشار ناموفقی ثبت نشده ✅", "ar": "لا توجد منشورات فاشلة ✅", "en": "No failed publishes ✅"},
    "padmin.monitor_disk_title": {"fa": "💾 منابع سرور", "ar": "💾 موارد الخادم", "en": "💾 Server resources"},
    "padmin.monitor_disk_body": {
        "fa": "<b>دیسک:</b> {disk_used}٪ استفاده‌شده ({disk_used_gb} از {disk_total_gb} گیگابایت — {disk_free_gb} گیگابایت آزاد)\n<b>حافظه (RAM):</b> {mem_used}٪ استفاده‌شده ({mem_used_mb} از {mem_total_mb} مگابایت)\n<b>بار سیستم (Load Average):</b> {load1} / {load5} / {load15} (۱، ۵، ۱۵ دقیقه)\n<b>حجم دیتابیس:</b> {db_size}",
        "ar": "<b>القرص:</b> {disk_used}٪ مستخدم ({disk_used_gb} من {disk_total_gb} جيجابايت — {disk_free_gb} جيجابايت متاح)\n<b>الذاكرة:</b> {mem_used}٪ مستخدمة ({mem_used_mb} من {mem_total_mb} ميجابايت)\n<b>متوسط الحمل:</b> {load1} / {load5} / {load15} (١، ٥، ١٥ دقيقة)\n<b>حجم قاعدة البيانات:</b> {db_size}",
        "en": "<b>Disk:</b> {disk_used}% used ({disk_used_gb} of {disk_total_gb} GB — {disk_free_gb} GB free)\n<b>Memory:</b> {mem_used}% used ({mem_used_mb} of {mem_total_mb} MB)\n<b>Load average:</b> {load1} / {load5} / {load15} (1, 5, 15 min)\n<b>Database size:</b> {db_size}",
    },
    "padmin.monitor_unavailable": {"fa": "در دسترس نیست", "ar": "غير متاح", "en": "unavailable"},
    "padmin.monitor_changelog_button": {"fa": "🆕 آخرین به‌روزرسانی‌های ربات", "ar": "🆕 آخر تحديثات البوت", "en": "🆕 Recent bot updates"},
    "padmin.monitor_changelog_title": {"fa": "🆕 آخرین به‌روزرسانی‌های ربات", "ar": "🆕 آخر تحديثات البوت", "en": "🆕 Recent bot updates"},
    "padmin.monitor_changelog_intro": {
        "fa": "این فهرست مستقیماً از تاریخچه‌ی تغییرات کد ربات ساخته می‌شود — با هر تغییر جدید خودکار به‌روز می‌شود و هیچ موردی از آن حذف نمی‌شود.",
        "ar": "تُبنى هذه القائمة مباشرة من سجل تغييرات كود البوت — تتحدث تلقائيًا مع كل تغيير جديد ولا يُحذف منها أي عنصر.",
        "en": "This list is built directly from the bot's own code history — it updates automatically with every new change and nothing is ever removed from it.",
    },
    "padmin.monitor_changelog_entry": {
        "fa": "🗓 {date}\n📝 {subject}{description}\n📄 فایل‌های تغییر یافته: {files}",
        "ar": "🗓 {date}\n📝 {subject}{description}\n📄 الملفات المتغيّرة: {files}",
        "en": "🗓 {date}\n📝 {subject}{description}\n📄 Changed files: {files}",
    },
    "padmin.monitor_changelog_description": {"fa": "\nتوضیح: {text}", "ar": "\nالوصف: {text}", "en": "\nDetails: {text}"},
    "padmin.monitor_changelog_more_files": {"fa": " (+{count} مورد دیگر)", "ar": " (+{count} أخرى)", "en": " (+{count} more)"},
    "padmin.monitor_changelog_more_button": {"fa": "⏪ موارد قدیمی‌تر", "ar": "⏪ عناصر أقدم", "en": "⏪ Older entries"},
    "padmin.monitor_changelog_unavailable": {
        "fa": "امکان خواندن تاریخچه‌ی تغییرات از روی سرور وجود نداشت (git در دسترس نیست).",
        "ar": "تعذّرت قراءة سجل التغييرات من الخادم (git غير متاح).",
        "en": "Couldn't read the change history from the server (git unavailable).",
    },
    "padmin.monitor_changelog_empty": {"fa": "هیچ تغییری ثبت نشده است.", "ar": "لا توجد تغييرات مسجّلة.", "en": "No changes recorded."},

    # --- platform admin: payments ---
    "padmin.no_pending_payments": {"fa": "پرداختی در انتظار بررسی نیست.", "ar": "لا توجد مدفوعات قيد المراجعة.", "en": "No payments are pending review."},
    "padmin.pending_payments_title": {"fa": "💳 پرداخت‌های در انتظار بررسی:", "ar": "💳 المدفوعات قيد المراجعة:", "en": "💳 Payments pending review:"},
    "padmin.abantest_button": {"fa": "🧪 تست اتصال درگاه پرداخت", "ar": "🧪 اختبار اتصال بوابة الدفع", "en": "🧪 Test payment gateway connection"},
    "padmin.abantest_result": {
        "fa": "✅ اتصال برقرار است — یک فاکتور آزمایشی ساخته شد (فقط برای تست، پرداخت آن لازم نیست):\n\nشناسه: {invoice_id}\nمبلغ قابل پرداخت: {payable} تومان\nلینک: {url}\n\nمی‌توانید وضعیتش را بررسی کنید یا لغوش کنید.",
        "ar": "✅ الاتصال يعمل — تم إنشاء فاتورة اختبار (لا داعي لدفعها):\n\nالمعرف: {invoice_id}\nالمبلغ: {payable} تومان\nالرابط: {url}",
        "en": "✅ Connection works — a test invoice was created (no need to actually pay it):\n\nID: {invoice_id}\nPayable: {payable} Toman\nLink: {url}\n\nYou can check its status or cancel it.",
    },
    "padmin.abantest_error": {
        "fa": "❌ اتصال به AbanGateway ناموفق بود: {error}\n\nتوکن را از «🔑 تنظیم توکن AbanGateway» بررسی/دوباره وارد کنید.",
        "ar": "❌ فشل الاتصال بـ AbanGateway: {error}",
        "en": "❌ Connection to AbanGateway failed: {error}\n\nCheck/re-enter the token from “🔑 Set AbanGateway token”.",
    },
    "padmin.abantest_error_insufficient_wallet": {
        "fa": "⚠️ توکن و اتصال درست است — مشکل از موجودی است. کیف‌پول کارمزد حساب AbanGateway شما خالی است، برای همین حتی این فاکتور آزمایشی هم باز نمی‌شود. تا وقتی این کیف‌پول شارژ نشود، پرداخت کارت‌به‌کارت برای مشتریان واقعی هم کار نمی‌کند.\n\nاز پنل خودِ AbanGateway (abangateway.ir) وارد شوید و کیف‌پول کارمزد را شارژ کنید، سپس دوباره تست بزنید.",
        "ar": "⚠️ الرمز والاتصال سليمان — المشكلة في الرصيد. محفظة الرسوم في حساب AbanGateway فارغة، لذلك حتى هذه الفاتورة التجريبية لا تُفتح. سجّل الدخول إلى لوحة AbanGateway واشحن محفظة الرسوم، ثم أعد الاختبار.",
        "en": "⚠️ The token and connection are fine — this is a balance issue. Your AbanGateway account's fee wallet is empty, so even this test invoice can't open. Real customer card-to-card payments won't work either until it's topped up.\n\nLog into your AbanGateway dashboard (abangateway.ir) and top up the fee wallet, then run the test again.",
    },
    "padmin.abantest_status_button": {"fa": "🔄 بررسی وضعیت", "ar": "🔄 التحقق من الحالة", "en": "🔄 Check status"},
    "padmin.abantest_status_result": {"fa": "وضعیت فعلی: {status}", "ar": "الحالة الحالية: {status}", "en": "Current status: {status}"},
    "padmin.abantest_cancel_button": {"fa": "❌ لغو فاکتور تست", "ar": "❌ إلغاء فاتورة الاختبار", "en": "❌ Cancel test invoice"},
    "padmin.abantest_cancelled": {"fa": "فاکتور تست لغو شد.", "ar": "تم إلغاء فاتورة الاختبار.", "en": "Test invoice cancelled."},
    "padmin.abantoken_button": {"fa": "🔑 تنظیم توکن درگاه پرداخت", "ar": "🔑 ضبط رمز بوابة الدفع", "en": "🔑 Set payment gateway token"},
    "padmin.abantoken_status_set": {"fa": "تنظیم‌شده ({masked})", "ar": "مضبوط ({masked})", "en": "Set ({masked})"},
    "padmin.abantoken_status_unset": {"fa": "تنظیم نشده", "ar": "غير مضبوط", "en": "Not set"},
    "padmin.abantoken_ask": {
        "fa": "وضعیت فعلی توکن: {status}\n\nتوکن جدید AbanGateway را ارسال کنید تا از همین الان برای پرداخت‌های واقعی استفاده شود — نیازی به ری‌استارت یا دیپلوی نیست.",
        "ar": "حالة الرمز الحالية: {status}\n\nأرسل رمز AbanGateway الجديد ليُستخدم فورًا للمدفوعات الحقيقية — لا حاجة لإعادة التشغيل أو النشر.",
        "en": "Current token status: {status}\n\nSend the new AbanGateway token — it takes effect for real payments immediately, no restart or deploy needed.",
    },
    "padmin.abantoken_clear_button": {"fa": "🗑 حذف توکن ذخیره‌شده", "ar": "🗑 حذف الرمز المحفوظ", "en": "🗑 Remove stored token"},
    "padmin.abantoken_cleared": {
        "fa": "✅ توکن ذخیره‌شده حذف شد. اگر در .env سرور توکنی تنظیم شده باشد از همان استفاده می‌شود؛ در غیر این صورت پرداخت کارت‌به‌کارت غیرفعال می‌ماند.",
        "ar": "✅ تم حذف الرمز المحفوظ. إذا كان هناك رمز مضبوط في .env على الخادم سيُستخدم؛ وإلا يبقى الدفع بالبطاقة معطلاً.",
        "en": "✅ Stored token removed. If .env on the server has a token set, that's used instead; otherwise card-to-card payment stays disabled.",
    },
    "padmin.abantoken_invalid": {
        "fa": "این متن یک توکن معتبر به نظر نمی‌رسد (خیلی کوتاه است یا فاصله دارد). دوباره ارسال کنید:",
        "ar": "هذا النص لا يبدو رمزًا صالحًا (قصير جدًا أو يحتوي مسافات). أرسله مرة أخرى:",
        "en": "That doesn't look like a valid token (too short, or contains spaces). Send it again:",
    },
    "padmin.abantoken_saved": {
        "fa": "✅ توکن ذخیره شد ({masked}). از همین الان برای پرداخت‌های واقعی استفاده می‌شود.",
        "ar": "✅ تم حفظ الرمز ({masked}). سيُستخدم فورًا للمدفوعات الحقيقية.",
        "en": "✅ Token saved ({masked}). It's used for real payments starting now.",
    },
    "padmin.payment_receipt_caption": {"fa": "مبلغ: {amount}\nروش: {method}", "ar": "المبلغ: {amount}\nالطريقة: {method}", "en": "Amount: {amount}\nMethod: {method}"},
    "padmin.payment_detail": {
        "fa": "پرداخت {short_id} — فضای کاری: {workspace_short_id}\nپلن: {plan_name}\nدرخواست‌کننده: {requester}\nتاریخ و ساعت درخواست: {requested_at}",
        "ar": "الدفعة {short_id} — مساحة العمل: {workspace_short_id}\nالخطة: {plan_name}\nمقدّم الطلب: {requester}\nتاريخ ووقت الطلب: {requested_at}",
        "en": "Payment {short_id} — Workspace: {workspace_short_id}\nPlan: {plan_name}\nRequested by: {requester}\nRequested at: {requested_at}",
    },
    "padmin.payment_request_details": {
        "fa": "\n\nجزئیات درخواست:\n{notes}",
        "ar": "\n\nتفاصيل الطلب:\n{notes}",
        "en": "\n\nRequest details:\n{notes}",
    },
    "padmin.approve_button": {"fa": "✅ تأیید", "ar": "✅ تأكيد", "en": "✅ Approve"},
    "padmin.approve_and_set_duration_button": {"fa": "✅ تأیید و تعیین مدت", "ar": "✅ تأكيد وتحديد المدة", "en": "✅ Approve & set duration"},
    "padmin.reject_button": {"fa": "❌ رد", "ar": "❌ رفض", "en": "❌ Reject"},
    "padmin.payment_approved": {"fa": "تأیید شد ✅", "ar": "تم التأكيد ✅", "en": "Approved ✅"},
    "padmin.payment_rejected": {"fa": "رد شد ❌", "ar": "تم الرفض ❌", "en": "Rejected ❌"},
    "padmin.ask_duration_days": {"fa": "مدت اشتراک را به روز ارسال کنید (مثلاً 30):", "ar": "أرسل مدة الاشتراك بالأيام (مثلاً 30):", "en": "Send the subscription duration in days (e.g. 30):"},
    "padmin.invalid_duration": {"fa": "لطفاً یک عدد صحیح مثبت (روز) ارسال کنید:", "ar": "يرجى إرسال رقم صحيح موجب (بالأيام):", "en": "Please send a positive whole number (days):"},
    "padmin.duration_approved": {
        "fa": "✅ تأیید شد — اشتراک به مدت {days} روز فعال شد.",
        "ar": "✅ تم التأكيد — تم تفعيل الاشتراك لمدة {days} يومًا.",
        "en": "✅ Approved — subscription activated for {days} days.",
    },
    "padmin.ask_duration_mode": {
        "fa": "مدت اشتراک چطور تعیین شود؟",
        "ar": "كيف تريد تحديد مدة الاشتراك؟",
        "en": "How should the subscription duration be set?",
    },
    "padmin.duration_by_days_button": {"fa": "🔢 تعداد روز", "ar": "🔢 عدد الأيام", "en": "🔢 Number of days"},
    "padmin.duration_by_date_g_button": {"fa": "📅 تاریخ پایان (میلادی)", "ar": "📅 تاريخ الانتهاء (ميلادي)", "en": "📅 End date (Gregorian)"},
    "padmin.duration_by_date_j_button": {"fa": "📅 تاریخ پایان (شمسی)", "ar": "📅 تاريخ الانتهاء (هجري شمسي)", "en": "📅 End date (Jalali)"},
    "padmin.ask_expires_date_gregorian": {
        "fa": "تاریخ پایان اشتراک را به میلادی و به شکل YYYY-MM-DD ارسال کنید (مثلاً 2026-12-31):",
        "ar": "أرسل تاريخ انتهاء الاشتراك بالتقويم الميلادي بصيغة YYYY-MM-DD (مثلاً 2026-12-31):",
        "en": "Send the subscription end date in Gregorian, as YYYY-MM-DD (e.g. 2026-12-31):",
    },
    "padmin.ask_expires_date_jalali": {
        "fa": "تاریخ پایان اشتراک را به شمسی و به شکل ۱۴۰۴-۱۰-۱۱ یا 1404-10-11 ارسال کنید:",
        "ar": "أرسل تاريخ انتهاء الاشتراك بالتقويم الهجري الشمسي بصيغة 1404-10-11:",
        "en": "Send the subscription end date in the Jalali (Persian) calendar, as YYYY-MM-DD (e.g. 1404-10-11):",
    },
    "padmin.invalid_expires_date": {
        "fa": "تاریخ نامعتبر است. لطفاً دوباره به شکل درست ارسال کنید:",
        "ar": "تاريخ غير صالح. يرجى إرساله بالصيغة الصحيحة مرة أخرى:",
        "en": "Invalid date. Please send it again in the correct format:",
    },
    "padmin.expires_date_in_past": {
        "fa": "تاریخ باید در آینده باشد. لطفاً یک تاریخ دیگر ارسال کنید:",
        "ar": "يجب أن يكون التاريخ في المستقبل. يرجى إرسال تاريخ آخر:",
        "en": "The date must be in the future. Please send a different date:",
    },
    "padmin.expires_date_approved": {
        "fa": "✅ تأیید شد — اشتراک تا تاریخ {date} (میلادی) فعال شد.",
        "ar": "✅ تم التأكيد — تم تفعيل الاشتراك حتى {date} (ميلادي).",
        "en": "✅ Approved — subscription activated until {date} (Gregorian).",
    },

    # --- platform admin: plans ---
    "padmin.price_unknown": {"fa": "نامشخص (به‌زودی)", "ar": "غير محدد (قريبًا)", "en": "Unknown (TBD)"},
    "padmin.price_free": {"fa": "رایگان", "ar": "مجاني", "en": "Free"},
    "padmin.price_negotiated": {"fa": "توافقی (بدون قیمت ثابت)", "ar": "بالتفاوض (بدون سعر ثابت)", "en": "Negotiated (no fixed price)"},
    "padmin.plans_title": {"fa": "💠 پلن‌های اشتراک:", "ar": "💠 خطط الاشتراك:", "en": "💠 Subscription plans:"},
    "padmin.plan_detail": {
        "fa": "پلن: {name} ({plan_key})\nقیمت: {price}\nمدت: {duration_days} روز\nمحدودیت‌ها: {limits}\nسقف تعداد کاربران: {max_subscribers}\nوضعیت: {status}",
        "ar": "الخطة: {name} ({plan_key})\nالسعر: {price}\nالمدة: {duration_days} يومًا\nالحدود: {limits}\nالحد الأقصى للمشتركين: {max_subscribers}\nالحالة: {status}",
        "en": "Plan: {name} ({plan_key})\nPrice: {price}\nDuration: {duration_days} days\nLimits: {limits}\nMax subscribers: {max_subscribers}\nStatus: {status}",
    },
    "padmin.plan_max_subscribers_unlimited": {"fa": "نامحدود", "ar": "غير محدود", "en": "unlimited"},
    "padmin.edit_name_button": {"fa": "✏️ ویرایش نام پلن", "ar": "✏️ تعديل اسم الخطة", "en": "✏️ Edit plan name"},
    "padmin.ask_new_name": {"fa": "نام جدید پلن را ارسال کنید:", "ar": "أرسل اسم الخطة الجديد:", "en": "Send the plan's new name:"},
    "padmin.edit_max_subscribers_button": {"fa": "🔢 ویرایش سقف تعداد کاربران", "ar": "🔢 تعديل الحد الأقصى للمشتركين", "en": "🔢 Edit max subscribers"},
    "padmin.ask_new_max_subscribers": {"fa": "حداکثر تعداد اشتراک فعال هم‌زمان روی این پلن را ارسال کنید (یا `-` برای نامحدود):", "ar": "أرسل الحد الأقصى لعدد الاشتراكات النشطة في وقت واحد على هذه الخطة (أو `-` لعدم التحديد):", "en": "Send the max number of simultaneously-active subscriptions on this plan (or `-` for unlimited):"},
    "padmin.max_subscribers_updated": {"fa": "✅ سقف تعداد کاربران به‌روزرسانی شد.", "ar": "✅ تم تحديث الحد الأقصى للمشتركين.", "en": "✅ Max subscribers updated."},
    "padmin.ask_plan_max_subscribers": {"fa": "حداکثر تعداد اشتراک فعال هم‌زمان روی این پلن را ارسال کنید (یا `-` برای نامحدود):", "ar": "أرسل الحد الأقصى لعدد الاشتراكات النشطة في وقت واحد على هذه الخطة (أو `-` لعدم التحديد):", "en": "Send the max number of simultaneously-active subscriptions on this plan (or `-` for unlimited):"},
    "padmin.invalid_max_subscribers": {"fa": "لطفاً یک عدد صحیح مثبت یا `-` (برای نامحدود) ارسال کنید.", "ar": "الرجاء إرسال رقم صحيح موجب أو `-` (لعدم التحديد).", "en": "Please send a positive whole number, or `-` for unlimited."},
    "padmin.name_updated": {
        "fa": "✅ نام پلن به «{name}» تغییر کرد.",
        "ar": "✅ تم تغيير اسم الخطة إلى «{name}».",
        "en": "✅ Plan name changed to “{name}”.",
    },
    "padmin.edit_price_button": {"fa": "✏️ ویرایش قیمت", "ar": "✏️ تعديل السعر", "en": "✏️ Edit price"},
    "padmin.ask_new_price": {
        "fa": "قیمت جدید را به عدد ارسال کنید (مثلاً 150000)، یا `0` برای رایگان کردن:",
        "ar": "أرسل السعر الجديد كرقم (مثلاً 150000)، أو `0` لجعله مجانيًا:",
        "en": "Send the new price as a number (e.g. 150000), or `0` to make it free:",
    },
    "padmin.invalid_price": {"fa": "لطفاً فقط عدد ارسال کنید:", "ar": "يرجى إرسال رقم فقط:", "en": "Please send a number only:"},
    "padmin.price_updated": {
        "fa": "✅ قیمت پلن «{name}» به {price} تغییر کرد.",
        "ar": "✅ تم تغيير سعر خطة «{name}» إلى {price}.",
        "en": "✅ Price of plan “{name}” changed to {price}.",
    },
    "padmin.add_plan_button": {"fa": "➕ افزودن پلن جدید", "ar": "➕ إضافة خطة جديدة", "en": "➕ Add new plan"},
    "padmin.deactivate_plan_button": {"fa": "⛔️ غیرفعال‌سازی موقت پلن", "ar": "⛔️ إلغاء تفعيل الخطة مؤقتًا", "en": "⛔️ Temporarily disable plan"},
    "padmin.activate_plan_button": {"fa": "♻️ فعال‌سازی پلن", "ar": "♻️ تفعيل الخطة", "en": "♻️ Activate plan"},
    "padmin.plan_activated": {"fa": "✅ پلن فعال شد.", "ar": "✅ تم تفعيل الخطة.", "en": "✅ Plan activated."},
    "padmin.delete_plan_button": {"fa": "🗑 حذف کامل پلن", "ar": "🗑 حذف الخطة نهائيًا", "en": "🗑 Permanently delete plan"},
    "padmin.delete_plan_confirm": {
        "fa": "⚠️ پلن «{name}» کاملاً و برای همیشه حذف می‌شود (این کار فقط برای پلن‌هایی که هیچ اشتراک/پرداختی رویشان ثبت نشده امکان‌پذیر است). این کار غیرقابل بازگشت است. مطمئنید؟",
        "ar": "⚠️ سيتم حذف الخطة «{name}» نهائيًا (هذا ممكن فقط للخطط التي لم يُسجَّل عليها أي اشتراك/دفعة). لا يمكن التراجع عن هذا. هل أنت متأكد؟",
        "en": "⚠️ Plan “{name}” will be permanently deleted (only possible for plans with zero recorded subscriptions/payments). This can't be undone. Are you sure?",
    },
    "padmin.delete_plan_confirm_button": {"fa": "🗑 بله، حذف کن", "ar": "🗑 نعم، احذف", "en": "🗑 Yes, delete"},
    "padmin.plan_deleted": {"fa": "✅ پلن حذف شد.", "ar": "✅ تم حذف الخطة.", "en": "✅ Plan deleted."},
    "padmin.plan_not_deletable_system": {
        "fa": "این یکی از پلن‌های پیش‌فرض پلتفرم است و قابل حذف کامل نیست — به‌جایش می‌توانید «غیرفعال‌سازی موقت پلن» را بزنید تا از فهرست خرید کاربران حذف شود.",
        "ar": "هذه إحدى خطط المنصة الافتراضية ولا يمكن حذفها نهائيًا — بدلاً من ذلك يمكنك استخدام «إلغاء تفعيل الخطة مؤقتًا» لإخفائها عن قائمة الشراء.",
        "en": "This is one of the platform's default plans and can't be permanently deleted — use “Temporarily disable plan” instead to hide it from the purchase menu.",
    },
    "padmin.plan_capacity_reached": {
        "fa": "⚠️ این پلن به سقف تعداد کاربران مجاز (max_subscribers) رسیده — فعال‌سازی انجام نشد. برای تأیید این پرداخت، یا سقف پلن را افزایش دهید یا یک اشتراک فعال دیگر روی همین پلن را لغو کنید، بعد دوباره تأیید بزنید.",
        "ar": "⚠️ بلغت هذه الخطة الحد الأقصى المسموح به للمشتركين (max_subscribers) — لم يتم التفعيل. لتأكيد هذه الدفعة، إمّا ارفع الحد الأقصى للخطة أو ألغِ اشتراكًا نشطًا آخر على نفس الخطة، ثم أعد المحاولة.",
        "en": "⚠️ This plan has reached its max_subscribers cap — activation didn't happen. To approve this payment, either raise the plan's cap or cancel another active subscription on it, then approve again.",
    },
    "padmin.plan_not_deletable_in_use": {
        "fa": "این پلن حداقل یک اشتراک/پرداخت ثبت‌شده دارد — حذف کامل آن باعث از‌بین‌رفتن سابقه‌ی پرداخت واقعی می‌شود. به‌جایش «غیرفعال‌سازی موقت پلن» را بزنید.",
        "ar": "لهذه الخطة اشتراك/دفعة واحدة مسجّلة على الأقل — حذفها نهائيًا سيؤدي إلى فقدان سجل دفع حقيقي. استخدم بدلاً من ذلك «إلغاء تفعيل الخطة مؤقتًا».",
        "en": "This plan has at least one recorded subscription/payment — permanently deleting it would destroy real payment history. Use “Temporarily disable plan” instead.",
    },
    "padmin.plan_deactivated": {
        "fa": "⛔️ پلن به‌طور موقت غیرفعال شد و دیگر در منوی خرید نمایش داده نمی‌شود. هر وقت خواستید از همین صفحه دوباره فعالش کنید.",
        "ar": "⛔️ تم إلغاء تفعيل الخطة مؤقتًا ولن تظهر بعد الآن في قائمة الشراء. يمكنك تفعيلها مرة أخرى من هذه الصفحة في أي وقت.",
        "en": "⛔️ Plan temporarily disabled and will no longer appear in the purchase menu. Re-enable it from this same screen whenever you want.",
    },
    "padmin.ask_plan_name": {
        "fa": "نام پلن جدید را ارسال کنید:",
        "ar": "أرسل اسم الخطة الجديدة:",
        "en": "Send the new plan's name:",
    },
    "padmin.invalid_plan_name": {
        "fa": "نام معتبر نیست، دوباره ارسال کنید:",
        "ar": "الاسم غير صالح، أرسله مرة أخرى:",
        "en": "That name isn't valid, send it again:",
    },
    "padmin.ask_plan_price": {
        "fa": "قیمت پلن را به عدد وارد کنید (مثلاً 150000)، یا `-` اگر هنوز مشخص نیست:",
        "ar": "أدخل سعر الخطة كرقم (مثلاً 150000)، أو `-` إذا لم يتحدد بعد:",
        "en": "Enter the plan's price as a number (e.g. 150000), or `-` if not decided yet:",
    },
    "padmin.ask_plan_duration": {
        "fa": "مدت اعتبار پلن را به روز وارد کنید (مثلاً 30):",
        "ar": "أدخل مدة صلاحية الخطة بالأيام (مثلاً 30):",
        "en": "Enter the plan's duration in days (e.g. 30):",
    },
    "padmin.ask_plan_channels_limit": {
        "fa": "حداکثر تعداد کانال‌های مجاز در این پلن را وارد کنید:",
        "ar": "أدخل الحد الأقصى لعدد القنوات المسموح بها في هذه الخطة:",
        "en": "Enter the maximum number of channels allowed on this plan:",
    },
    "padmin.ask_plan_destinations_limit": {
        "fa": "حداکثر تعداد مقصدها (رله‌ها) را وارد کنید:",
        "ar": "أدخل الحد الأقصى لعدد الوجهات (إعادة النشر):",
        "en": "Enter the maximum number of destinations (relays):",
    },
    "padmin.ask_plan_admins_limit": {
        "fa": "حداکثر تعداد ادمین‌های فضای کاری را وارد کنید:",
        "ar": "أدخل الحد الأقصى لعدد مسؤولي مساحة العمل:",
        "en": "Enter the maximum number of workspace admins:",
    },
    "padmin.invalid_plan_number": {
        "fa": "لطفاً یک عدد صحیح مثبت ارسال کنید:",
        "ar": "يرجى إرسال رقم صحيح موجب:",
        "en": "Please send a positive whole number:",
    },
    "padmin.plan_created": {
        "fa": "✅ پلن «{name}» ساخته شد.",
        "ar": "✅ تم إنشاء خطة «{name}».",
        "en": "✅ Plan “{name}” created.",
    },

    # --- platform admin: mandatory membership (force subscription) ---
    "padmin.force_sub_title": {"fa": "🔒 عضویت اجباری:", "ar": "🔒 الاشتراك الإلزامي:", "en": "🔒 Mandatory membership:"},
    "padmin.add_button": {"fa": "➕ افزودن", "ar": "➕ إضافة", "en": "➕ Add"},
    "padmin.ask_membership_title": {"fa": "عنوان نمایشی کانال/گروه را ارسال کنید:", "ar": "أرسل الاسم المعروض للقناة/المجموعة:", "en": "Send a display title for the channel/group:"},
    "padmin.ask_membership_chat_id": {
        "fa": (
            "شناسه (chat_id) کانال/گروه را ارسال کنید:\n\n"
            "⚠️ فرمت باید یکی از این دو حالت باشد، وگرنه بررسی عضویت هیچ‌وقت درست کار نمی‌کند:\n"
            "• یوزرنیم عمومی، با @ در ابتدا — مثال: <code>@my_channel</code>\n"
            "• شناسه عددی، برای کانال/گروه خصوصی — همیشه با <code>-100</code> شروع می‌شود، مثال: <code>-1001234567890</code>\n\n"
            "برای گرفتن شناسه عددی: یک پیام از آن کانال/گروه را به ربات @userinfobot فوروارد کنید."
        ),
        "ar": (
            "أرسل معرف (chat_id) القناة/المجموعة:\n\n"
            "⚠️ يجب أن يكون التنسيق أحد هذين الشكلين، وإلا فلن يعمل التحقق من العضوية بشكل صحيح أبدًا:\n"
            "• اسم مستخدم عام، يبدأ بـ @ — مثال: <code>@my_channel</code>\n"
            "• معرف رقمي، للقناة/المجموعة الخاصة — يبدأ دائمًا بـ <code>-100</code>، مثال: <code>-1001234567890</code>\n\n"
            "للحصول على المعرف الرقمي: قم بإعادة توجيه رسالة من تلك القناة/المجموعة إلى بوت @userinfobot."
        ),
        "en": (
            "Send the channel/group's chat_id:\n\n"
            "⚠️ It must be in one of these two formats, or membership checks will never work correctly:\n"
            "• A public username, starting with @ — e.g. <code>@my_channel</code>\n"
            "• A numeric id, for a private channel/group — always starts with <code>-100</code>, e.g. <code>-1001234567890</code>\n\n"
            "To get the numeric id: forward a message from that channel/group to the @userinfobot bot."
        ),
    },
    "padmin.ask_invite_link": {"fa": "لینک دعوت را ارسال کنید (یا `-` برای رد کردن):", "ar": "أرسل رابط الدعوة (أو `-` للتخطي):", "en": "Send the invite link (or `-` to skip):"},
    "padmin.membership_added": {"fa": "✅ اضافه شد.", "ar": "✅ تمت الإضافة.", "en": "✅ Added."},
    "padmin.membership_detail": {
        "fa": "{title}\nشناسه چت: <code>{chat_id}</code>\nلینک دعوت: {invite_link}\nمحدوده: {scope}\nترتیب نمایش: {display_order}",
        "ar": "{title}\nمعرف المحادثة: <code>{chat_id}</code>\nرابط الدعوة: {invite_link}\nالنطاق: {scope}\nترتيب العرض: {display_order}",
        "en": "{title}\nchat_id: <code>{chat_id}</code>\ninvite link: {invite_link}\nscope: {scope}\ndisplay order: {display_order}",
    },
    "padmin.edit_membership_title_button": {"fa": "✏️ ویرایش عنوان", "ar": "✏️ تعديل العنوان", "en": "✏️ Edit title"},
    "padmin.edit_membership_chat_id_button": {"fa": "✏️ ویرایش شناسه چت", "ar": "✏️ تعديل معرف المحادثة", "en": "✏️ Edit chat_id"},
    "padmin.edit_membership_link_button": {"fa": "🔗 ویرایش لینک دعوت", "ar": "🔗 تعديل رابط الدعوة", "en": "🔗 Edit invite link"},
    "padmin.edit_membership_order_button": {"fa": "🔢 ترتیب نمایش", "ar": "🔢 ترتيب العرض", "en": "🔢 Display order"},
    "padmin.ask_new_membership_title": {"fa": "عنوان جدید را ارسال کنید:", "ar": "أرسل العنوان الجديد:", "en": "Send the new title:"},
    "padmin.membership_title_updated": {"fa": "✅ عنوان به‌روزرسانی شد.", "ar": "✅ تم تحديث العنوان.", "en": "✅ Title updated."},
    "padmin.ask_new_membership_chat_id": {"fa": "شناسه (chat_id) جدید را ارسال کنید — بعد از این تغییر، وضعیت عضویت همه‌ی کاربران دوباره از ابتدا بررسی می‌شود:", "ar": "أرسل معرف (chat_id) جديد — بعد هذا التغيير، سيُعاد التحقق من عضوية جميع المستخدمين من جديد:", "en": "Send the new chat_id — after this change, every user's membership will be re-checked from scratch:"},
    "padmin.membership_chat_id_updated": {"fa": "✅ شناسه چت به‌روزرسانی شد.", "ar": "✅ تم تحديث معرف المحادثة.", "en": "✅ chat_id updated."},
    "padmin.ask_new_membership_link": {"fa": "لینک دعوت جدید را ارسال کنید (یا `-` برای حذف لینک):", "ar": "أرسل رابط الدعوة الجديد (أو `-` لحذف الرابط):", "en": "Send the new invite link (or `-` to remove it):"},
    "padmin.membership_link_updated": {"fa": "✅ لینک دعوت به‌روزرسانی شد.", "ar": "✅ تم تحديث رابط الدعوة.", "en": "✅ Invite link updated."},
    "padmin.ask_new_membership_order": {"fa": "عدد ترتیب نمایش را ارسال کنید (کوچک‌تر یعنی بالاتر/زودتر نمایش داده می‌شود):", "ar": "أرسل رقم ترتيب العرض (الأصغر يعني الظهور أولاً):", "en": "Send the display-order number (smaller shows first):"},
    "padmin.invalid_membership_order": {"fa": "لطفاً یک عدد صحیح ارسال کنید.", "ar": "الرجاء إرسال رقم صحيح.", "en": "Please send a whole number."},
    "padmin.membership_order_updated": {"fa": "✅ ترتیب نمایش به‌روزرسانی شد.", "ar": "✅ تم تحديث ترتيب العرض.", "en": "✅ Display order updated."},
    "padmin.test_connection_button": {"fa": "🧪 آزمایش اتصال", "ar": "🧪 اختبار الاتصال", "en": "🧪 Test connection"},
    "padmin.disable_button": {"fa": "⛔️ غیرفعال", "ar": "⛔️ تعطيل", "en": "⛔️ Disable"},
    "padmin.enable_button": {"fa": "✅ فعال", "ar": "✅ تفعيل", "en": "✅ Enable"},
    "padmin.delete_button": {"fa": "🗑 حذف", "ar": "🗑 حذف", "en": "🗑 Delete"},
    "padmin.membership_test_ok": {
        "fa": "✅ اتصال موفق بود — ربات در این چت وضعیت «{status}» دارد.\nبررسی عضویت کاربران باید درست کار کند.",
        "ar": "✅ نجح الاتصال — حالة البوت في هذه المحادثة هي «{status}».\nيجب أن يعمل التحقق من عضوية المستخدمين بشكل صحيح.",
        "en": "✅ Connection succeeded — the bot's status in this chat is “{status}”.\nUser membership checks should work correctly.",
    },
    "padmin.membership_test_wrong_status": {
        "fa": "⚠️ ربات این چت را پیدا کرد ولی وضعیتش «{status}» است — یعنی ربات واقعاً عضو/ادمین آن نیست.",
        "ar": "⚠️ وجد البوت هذه المحادثة لكن حالته «{status}» — أي أن البوت ليس عضوًا/مشرفًا فيها فعليًا.",
        "en": "⚠️ The bot found this chat, but its status is “{status}” — meaning it isn't actually a member/admin of it.",
    },
    "padmin.membership_test_failed": {
        "fa": "❌ اتصال ناموفق بود — تلگرام گفت:\n<code>{error}</code>\n\nمعمولاً یعنی شناسه چت اشتباه است (باید با @ یا با -100 شروع شود)، یا ربات هنوز عضو/ادمین آن چت نیست.",
        "ar": "❌ فشل الاتصال — قال تيليجرام:\n<code>{error}</code>\n\nعادةً يعني ذلك أن معرف المحادثة خاطئ (يجب أن يبدأ بـ @ أو -100)، أو أن البوت ليس عضوًا/مشرفًا في تلك المحادثة بعد.",
        "en": "❌ Connection failed — Telegram said:\n<code>{error}</code>\n\nThis usually means the chat_id is wrong (must start with @ or -100), or the bot isn't a member/admin of that chat yet.",
    },
    "padmin.membership_toggled": {"fa": "انجام شد", "ar": "تم", "en": "Done"},
    "padmin.membership_deleted": {"fa": "حذف شد.", "ar": "تم الحذف.", "en": "Deleted."},

    # --- platform admin: modules / feature flags ---
    "padmin.modules_title": {"fa": "🧩 قابلیت‌های پلتفرم:", "ar": "🧩 ميزات المنصة:", "en": "🧩 Platform features:"},
    "padmin.feature_toggled": {"fa": "تغییر یافت ✅", "ar": "تم التغيير ✅", "en": "Changed ✅"},

    # --- platform admin: admins ---
    "padmin.admins_title": {"fa": "🗂 مدیران پلتفرم:", "ar": "🗂 مديرو المنصة:", "en": "🗂 Platform admins:"},
    "padmin.add_admin_button": {"fa": "➕ افزودن مدیر", "ar": "➕ إضافة مدير", "en": "➕ Add admin"},
    "padmin.ask_admin_telegram_id": {
        "fa": "یوزرنیم (مثلاً @username) یا شناسه عددی تلگرام کاربر مورد نظر را ارسال کنید.\nنکته: برای افزودن با یوزرنیم، آن شخص باید حداقل یک‌بار ربات را استارت کرده باشد.",
        "ar": "أرسل اسم المستخدم (مثل @username@) أو معرف تيليجرام الرقمي للمستخدم المطلوب.\nملاحظة: للإضافة باسم المستخدم، يجب أن يكون قد بدأ البوت مرة واحدة على الأقل.",
        "en": "Send the target user's username (e.g. @username) or numeric Telegram id.\nNote: to add by username, that person must have started the bot at least once.",
    },
    "padmin.invalid_telegram_id": {"fa": "شناسه باید عددی باشد.", "ar": "يجب أن يكون المعرف رقمًا.", "en": "The id must be numeric."},
    "padmin.admin_username_not_found": {
        "fa": "❌ کاربری با این یوزرنیم پیدا نشد. این شخص باید حداقل یک‌بار ربات را استارت کرده باشد تا بتوانید با یوزرنیمش او را اضافه کنید — یا شناسه عددی تلگرامش را ارسال کنید.",
        "ar": "❌ لم يُعثر على مستخدم بهذا الاسم. يجب أن يكون هذا الشخص قد بدأ البوت مرة واحدة على الأقل لإضافته باسم المستخدم — أو أرسل معرفه الرقمي.",
        "en": "❌ No user found with that username. They must have started the bot at least once to be added by username — or send their numeric Telegram id instead.",
    },
    "padmin.pick_admin_role": {"fa": "نقش را انتخاب کنید:", "ar": "اختر الدور:", "en": "Pick the role:"},
    "padmin.admin_added": {"fa": "✅ مدیر با نقش «{role}» اضافه شد.", "ar": "✅ تمت إضافة المدير بدور «{role}».", "en": "✅ Admin added with role “{role}”."},
    "padmin.admin_detail": {
        "fa": "مدیر: {name}\nنقش: {role}\nوضعیت: {status}\nشناسه تلگرام: <code>{telegram_id}</code>",
        "ar": "المدير: {name}\nالدور: {role}\nالحالة: {status}\nمعرف تيليجرام: <code>{telegram_id}</code>",
        "en": "Admin: {name}\nRole: {role}\nStatus: {status}\ntelegram_id: <code>{telegram_id}</code>",
    },
    "padmin.admin_deactivate_button": {"fa": "🗑 حذف مدیر (لغو دسترسی)", "ar": "🗑 حذف المدير (إلغاء الوصول)", "en": "🗑 Remove admin (revoke access)"},
    "padmin.admin_reactivate_button": {"fa": "♻️ فعال‌سازی دوباره", "ar": "♻️ إعادة التفعيل", "en": "♻️ Reactivate"},
    "padmin.admin_deactivate_confirm": {
        "fa": "⚠️ با این کار دسترسی «{name}» به پنل مدیریت لغو می‌شود. هر وقت خواستید می‌توانید از همین صفحه دوباره فعالش کنید. مطمئنید؟",
        "ar": "⚠️ سيتم إلغاء وصول «{name}» إلى لوحة الإدارة. يمكنك إعادة تفعيله من هذه الصفحة في أي وقت. هل أنت متأكد؟",
        "en": "⚠️ This revokes “{name}”'s access to the admin panel. You can reactivate them from this same screen any time. Are you sure?",
    },
    "padmin.admin_deactivate_confirm_button": {"fa": "🗑 بله، دسترسی را لغو کن", "ar": "🗑 نعم، ألغِ الوصول", "en": "🗑 Yes, revoke access"},
    "padmin.admin_deactivated_msg": {"fa": "✅ دسترسی این مدیر لغو شد.", "ar": "✅ تم إلغاء وصول هذا المدير.", "en": "✅ This admin's access was revoked."},
    "padmin.admin_reactivated_msg": {"fa": "✅ دسترسی این مدیر دوباره فعال شد.", "ar": "✅ تمت إعادة تفعيل وصول هذا المدير.", "en": "✅ This admin's access was reactivated."},
    "padmin.root_admin_only": {
        "fa": "⛔️ فقط مدیر اصلی پلتفرم (@Mohamadafsahi) می‌تواند دسترسی یک مدیر را حذف یا فعال کند.",
        "ar": "⛔️ فقط المدير الرئيسي للمنصة (@Mohamadafsahi) يمكنه حذف أو تفعيل وصول أحد المديرين.",
        "en": "⛔️ Only the platform's root admin (@Mohamadafsahi) can remove or reactivate an admin's access.",
    },

    # --- platform admin: bot status (maintenance mode + section killswitch) ---
    "botstatus.maintenance_active_message": {
        "fa": "🚧 ربات موقتاً برای انجام تعمیرات در دسترس نیست. لطفاً کمی بعد دوباره امتحان کنید.",
        "ar": "🚧 البوت غير متاح مؤقتًا للصيانة. يرجى المحاولة لاحقًا.",
        "en": "🚧 The bot is temporarily unavailable for maintenance. Please try again shortly.",
    },
    "botstatus.section_disabled_message": {
        "fa": "⛔️ این بخش موقتاً توسط مدیریت ربات از دسترس خارج شده است. لطفاً کمی بعد دوباره امتحان کنید.",
        "ar": "⛔️ تم إيقاف هذا القسم مؤقتًا من قِبل إدارة البوت. يرجى المحاولة لاحقًا.",
        "en": "⛔️ This section has been temporarily disabled by the bot's admin. Please try again shortly.",
    },
    "padmin.bot_status_menu_title": {"fa": "🚦 وضعیت ربات — یک بخش را انتخاب کنید:", "ar": "🚦 حالة البوت — اختر قسمًا:", "en": "🚦 Bot status — pick a section:"},
    "padmin.bot_status_maintenance_button": {"fa": "🚧 حالت تعمیر (خروج موقت کاربران)", "ar": "🚧 وضع الصيانة (إخراج المستخدمين مؤقتًا)", "en": "🚧 Maintenance mode (temporarily lock out users)"},
    "padmin.bot_status_sections_button": {"fa": "🧩 غیرفعال‌سازی بخش‌های ربات", "ar": "🧩 إيقاف أقسام البوت", "en": "🧩 Disable bot sections"},
    "padmin.maintenance_title": {"fa": "🚧 حالت تعمیر", "ar": "🚧 وضع الصيانة", "en": "🚧 Maintenance mode"},
    "padmin.maintenance_status_off": {"fa": "وضعیت: 🟢 خاموش — همه کاربران دسترسی عادی دارند.", "ar": "الحالة: 🟢 متوقف — كل المستخدمين لديهم وصول طبيعي.", "en": "Status: 🟢 Off — everyone has normal access."},
    "padmin.maintenance_status_active": {"fa": "وضعیت: 🔴 فعال — کاربران عادی در حال حاضر نمی‌توانند از ربات استفاده کنند (مدیران پلتفرم مستثنی هستند).", "ar": "الحالة: 🔴 مفعّل — لا يمكن للمستخدمين العاديين استخدام البوت حاليًا (مديرو المنصة مستثنون).", "en": "Status: 🔴 Active — regular users can't use the bot right now (Platform Admins are exempt)."},
    "padmin.maintenance_status_scheduled": {"fa": "وضعیت: 🟡 زمان‌بندی‌شده — از {eta} فعال می‌شود.", "ar": "الحالة: 🟡 مجدول — سيُفعّل من {eta}.", "en": "Status: 🟡 Scheduled — will activate at {eta}."},
    "padmin.bot_status_now_button": {"fa": "⚡️ همین الان", "ar": "⚡️ الآن", "en": "⚡️ Right now"},
    "padmin.bot_status_schedule_button": {"fa": "🕐 زمان‌بندی (بر حسب دقیقه)", "ar": "🕐 جدولة (بالدقائق)", "en": "🕐 Schedule (in minutes)"},
    "padmin.bot_status_enable_button": {"fa": "▶️ بازگردانی به حالت عادی", "ar": "▶️ العودة إلى الوضع الطبيعي", "en": "▶️ Restore to normal"},
    "padmin.ask_schedule_minutes": {
        "fa": "چند دقیقه‌ی دیگر اعمال شود؟ یک عدد ارسال کنید (مثلاً برای ۳۰ دقیقه‌ی دیگر: 30):",
        "ar": "بعد كم دقيقة يُطبّق؟ أرسل رقمًا (مثلاً 30 لمدة ٣٠ دقيقة):",
        "en": "How many minutes from now should this take effect? Send a number (e.g. 30 for 30 minutes from now):",
    },
    "padmin.invalid_schedule_minutes": {"fa": "لطفاً یک عدد صحیح مثبت ارسال کنید:", "ar": "يرجى إرسال رقم صحيح موجب:", "en": "Please send a positive whole number:"},
    "padmin.maintenance_enabled_now": {"fa": "✅ حالت تعمیر همین الان فعال شد. کاربران عادی تا لغوش نمی‌توانند از ربات استفاده کنند.", "ar": "✅ تم تفعيل وضع الصيانة الآن. لن يتمكن المستخدمون العاديون من استخدام البوت حتى الإلغاء.", "en": "✅ Maintenance mode is active now. Regular users can't use the bot until you turn it off."},
    "padmin.maintenance_scheduled_msg": {"fa": "✅ حالت تعمیر از {eta} فعال خواهد شد.", "ar": "✅ سيُفعّل وضع الصيانة من {eta}.", "en": "✅ Maintenance mode will activate at {eta}."},
    "padmin.maintenance_disabled_msg": {"fa": "✅ حالت تعمیر خاموش شد. کاربران عادی دوباره دسترسی دارند.", "ar": "✅ تم إيقاف وضع الصيانة. لدى المستخدمين العاديين وصول مرة أخرى.", "en": "✅ Maintenance mode is off. Regular users have access again."},
    "padmin.sections_title": {"fa": "🧩 غیرفعال‌سازی بخش‌های ربات — وضعیت فعلی:", "ar": "🧩 إيقاف أقسام البوت — الحالة الحالية:", "en": "🧩 Disable bot sections — current status:"},
    "padmin.section_status_off": {"fa": "وضعیت: 🟢 فعال و در دسترس کاربران.", "ar": "الحالة: 🟢 مفعّل ومتاح للمستخدمين.", "en": "Status: 🟢 Enabled and available to users."},
    "padmin.section_status_active": {"fa": "وضعیت: 🔴 غیرفعال — کاربران با پیام «موقتاً از دسترس خارج شده» مواجه می‌شوند.", "ar": "الحالة: 🔴 معطّل — يرى المستخدمون رسالة «معطّل مؤقتًا».", "en": "Status: 🔴 Disabled — users see a “temporarily unavailable” message."},
    "padmin.section_status_scheduled": {"fa": "وضعیت: 🟡 زمان‌بندی‌شده — از {eta} غیرفعال می‌شود.", "ar": "الحالة: 🟡 مجدول — سيُعطّل من {eta}.", "en": "Status: 🟡 Scheduled — will disable at {eta}."},
    "padmin.section_disabled_now_msg": {"fa": "✅ «{name}» همین الان غیرفعال شد.", "ar": "✅ تم إيقاف «{name}» الآن.", "en": "✅ “{name}” is disabled now."},
    "padmin.section_scheduled_msg": {"fa": "✅ «{name}» از {eta} غیرفعال خواهد شد.", "ar": "✅ سيُعطّل «{name}» من {eta}.", "en": "✅ “{name}” will be disabled at {eta}."},
    "padmin.section_enabled_msg": {"fa": "✅ «{name}» دوباره فعال شد.", "ar": "✅ تم تفعيل «{name}» مرة أخرى.", "en": "✅ “{name}” is enabled again."},

    # --- platform admin: users ---
    "padmin.users_title": {"fa": "👤 کاربران (۱۵ مورد اخیر):", "ar": "👤 المستخدمون (آخر ١٥):", "en": "👤 Users (last 15):"},
    "padmin.view_workspaces_button": {"fa": "🗂 مشاهده فضاهای کاری", "ar": "🗂 عرض مساحات العمل", "en": "🗂 View workspaces"},
    "padmin.suspend_button": {"fa": "🚫 تعلیق کاربر", "ar": "🚫 تعليق المستخدم", "en": "🚫 Suspend user"},
    "padmin.unsuspend_button": {"fa": "✅ رفع تعلیق", "ar": "✅ إلغاء التعليق", "en": "✅ Unsuspend"},
    "padmin.user_detail": {
        "fa": "کاربر: {name}\nوضعیت: {status}\nشناسه تلگرام: <code>{telegram_id}</code>",
        "ar": "المستخدم: {name}\nالحالة: {status}\nمعرف تيليجرام: <code>{telegram_id}</code>",
        "en": "User: {name}\nStatus: {status}\ntelegram_id: <code>{telegram_id}</code>",
    },
    "padmin.user_suspended": {"fa": "کاربر تعلیق شد.", "ar": "تم تعليق المستخدم.", "en": "User suspended."},
    "padmin.user_unsuspended": {"fa": "تعلیق کاربر رفع شد.", "ar": "تم إلغاء تعليق المستخدم.", "en": "User unsuspended."},
    "padmin.no_workspaces_for_user": {"fa": "این کاربر هنوز فضای کاری‌ای ندارد.", "ar": "لا توجد مساحة عمل لهذا المستخدم بعد.", "en": "This user doesn't have any workspace yet."},
    "padmin.user_workspaces_title": {"fa": "فضاهای کاری این کاربر:", "ar": "مساحات عمل هذا المستخدم:", "en": "This user's workspaces:"},
    "padmin.search_user_button": {"fa": "🔍 جستجوی کاربر", "ar": "🔍 بحث عن مستخدم", "en": "🔍 Search users"},
    "padmin.ask_search_query": {
        "fa": "بخشی از نام کاربری یا نام کامل را ارسال کنید:",
        "ar": "أرسل جزءًا من اسم المستخدم أو الاسم الكامل:",
        "en": "Send part of the username or full name:",
    },
    "padmin.search_results_title": {"fa": "🔍 نتایج جستجو:", "ar": "🔍 نتائج البحث:", "en": "🔍 Search results:"},
    "padmin.no_search_results": {"fa": "هیچ کاربری با این مشخصات پیدا نشد.", "ar": "لم يُعثر على أي مستخدم بهذه المواصفات.", "en": "No user matched that."},
    "padmin.delete_user_button": {"fa": "🗑 حذف کاربر", "ar": "🗑 حذف المستخدم", "en": "🗑 Delete user"},
    "padmin.delete_user_confirm": {
        "fa": "⚠️ با این کار نام‌کاربری و نام «{name}» برای همیشه پاک می‌شود و دسترسی او به ربات مسدود می‌گردد. سابقه‌ی پرداخت‌ها و فضاهای کاری او (برای یکپارچگی داده‌ها) حذف نمی‌شود. این عملیات قابل بازگشت نیست. مطمئنید؟",
        "ar": "⚠️ سيتم مسح اسم المستخدم والاسم الخاص بـ «{name}» نهائيًا وحظر وصوله إلى البوت. سجل المدفوعات ومساحات العمل يبقى (لسلامة البيانات). هذا الإجراء لا رجعة فيه. هل أنت متأكد؟",
        "en": "⚠️ This permanently clears “{name}”'s username/name and blocks their bot access. Their payment history and workspaces stay (for data integrity). This can't be undone. Are you sure?",
    },
    "padmin.delete_user_confirm_button": {"fa": "🗑 بله، حذف کن", "ar": "🗑 نعم، احذف", "en": "🗑 Yes, delete"},
    "padmin.user_deleted": {"fa": "✅ کاربر حذف شد.", "ar": "✅ تم حذف المستخدم.", "en": "✅ User deleted."},
    "padmin.workspace_detail": {
        "fa": "فضای کاری: {name}\nوضعیت: {status}\nکانال‌ها:\n{channels}\nاعضا: {members}\n",
        "ar": "مساحة العمل: {name}\nالحالة: {status}\nالقنوات:\n{channels}\nالأعضاء: {members}\n",
        "en": "Workspace: {name}\nStatus: {status}\nChannels:\n{channels}\nMembers: {members}\n",
    },
    "padmin.workspace_no_channels": {"fa": "— هیچ کانالی وصل نیست —", "ar": "— لا توجد قنوات —", "en": "— no channels linked —"},
    "padmin.workspace_active_subscription": {
        "fa": "اشتراک فعال تا: {expires}\n",
        "ar": "الاشتراك نشط حتى: {expires}\n",
        "en": "Active subscription until: {expires}\n",
    },
    "padmin.cancel_subscription_button": {"fa": "❌ لغو اشتراک", "ar": "❌ إلغاء الاشتراك", "en": "❌ Cancel subscription"},
    "padmin.subscription_cancelled": {"fa": "اشتراک لغو شد ✅", "ar": "تم إلغاء الاشتراك ✅", "en": "Subscription cancelled ✅"},

    # --- security (anti-spam + Platform Admin 2FA) ---
    "security.rate_limited": {
        "fa": "⏳ درخواست‌های شما زیاد شده. لطفاً کمی صبر کنید و دوباره امتحان کنید.",
        "ar": "⏳ لقد أرسلت طلبات كثيرة جدًا. الرجاء الانتظار قليلاً ثم المحاولة مرة أخرى.",
        "en": "⏳ You're sending requests too fast. Please wait a moment and try again.",
    },
    "padmin.menu.security": {"fa": "🔐 امنیت دو مرحله‌ای", "ar": "🔐 التحقق بخطوتين", "en": "🔐 Two-factor security"},
    "padmin.menu.user_defaults": {"fa": "🧩 تنظیمات پیش‌فرض کاربران", "ar": "🧩 الإعدادات الافتراضية للمستخدمين", "en": "🧩 User default settings"},
    "padmin.userdefaults_menu_title": {
        "fa": "🧩 تنظیمات پیش‌فرض کاربران\n\nهر موردی که در این بخش حذف یا جایگزین کنید، برای همه‌ی فضاهای کاری که خودشون چیزی سفارشی تنظیم نکرده‌ن اعمال می‌شه:",
        "ar": "🧩 الإعدادات الافتراضية للمستخدمين\n\nأي تغيير هنا ينطبق على كل مساحات العمل التي لم تُعدّ شيئًا خاصًا بها:",
        "en": "🧩 User default settings\n\nAnything you remove or replace here applies to every workspace that hasn't set its own custom version:",
    },
    "padmin.userdefaults_watermark_button": {"fa": "🖼 واترمارک پیش‌فرض", "ar": "🖼 العلامة المائية الافتراضية", "en": "🖼 Default watermark"},
    "padmin.userdefaults_instagram_button": {"fa": "🎬 تصاویر پیش‌فرض محتوای اینستاگرامی", "ar": "🎬 الصور الافتراضية لمحتوى إنستغرام", "en": "🎬 Default Instagram content images"},
    "padmin.userdefaults_status_default": {"fa": "🖼 وضعیت فعلی: پیش‌فرض استاندارد فعال است", "ar": "🖼 الحالة الحالية: الافتراضي القياسي مفعّل", "en": "🖼 Current: standard default is active"},
    "padmin.userdefaults_status_custom": {"fa": "🎨 وضعیت فعلی: جایگزین سفارشی شما فعال است", "ar": "🎨 الحالة الحالية: بديلك المخصص مفعّل", "en": "🎨 Current: your custom replacement is active"},
    "padmin.userdefaults_status_removed": {"fa": "⛔️ وضعیت فعلی: حذف شده — هیچ فضای کاری این پیش‌فرض رو نمی‌بینه", "ar": "⛔️ الحالة الحالية: محذوف — لا يراه أي مساحة عمل", "en": "⛔️ Current: removed — no workspace sees this default"},
    "padmin.userdefaults_remove_button": {"fa": "🗑 حذف برای همه", "ar": "🗑 حذف للجميع", "en": "🗑 Remove for everyone"},
    "padmin.userdefaults_restore_button": {"fa": "↩️ بازگردانی پیش‌فرض", "ar": "↩️ استعادة الافتراضي", "en": "↩️ Restore default"},
    "padmin.userdefaults_replace_button": {"fa": "🖼 جایگزینی برای همه", "ar": "🖼 استبدال للجميع", "en": "🖼 Replace for everyone"},
    "padmin.userdefaults_revert_button": {"fa": "♻️ بازگشت به پیش‌فرض استاندارد", "ar": "♻️ العودة للافتراضي القياسي", "en": "♻️ Revert to the standard default"},
    "padmin.userdefaults_removed_msg": {"fa": "✅ حذف شد — از این پس برای هیچ فضای کاری نمایش داده نمی‌شود.", "ar": "✅ تم الحذف لجميع مساحات العمل.", "en": "✅ Removed for every workspace."},
    "padmin.userdefaults_restored_msg": {"fa": "✅ بازگردانی شد.", "ar": "✅ تمت الاستعادة.", "en": "✅ Restored."},
    "padmin.userdefaults_reverted_msg": {"fa": "✅ به پیش‌فرض استاندارد بازگشت.", "ar": "✅ عاد للافتراضي القياسي.", "en": "✅ Reverted to the standard default."},
    "padmin.userdefaults_replaced_msg": {"fa": "✅ جایگزین شد — از این پس برای همه‌ی فضاهای کاری استفاده می‌شود.", "ar": "✅ تم الاستبدال لجميع مساحات العمل.", "en": "✅ Replaced for every workspace."},
    "padmin.userdefaults_ask_watermark_upload": {
        "fa": "تصویر لوگوی جایگزین را حتماً به‌صورت فایل (نه عکس) و فقط با فرمت PNG بفرستید:",
        "ar": "أرسل صورة الشعار البديل كملف (وليس كصورة) وبصيغة PNG فقط:",
        "en": "Send the replacement logo as a FILE (not a photo), PNG only:",
    },
    "padmin.userdefaults_ask_instagram_upload": {"fa": "تصویر پس‌زمینه‌ی جایگزین رو بفرستید (به‌صورت عکس):", "ar": "أرسل صورة الخلفية البديلة:", "en": "Send the replacement background image (as a photo):"},
    "padmin.userdefaults_invalid_upload": {"fa": "لطفاً یک عکس بفرستید:", "ar": "يرجى إرسال صورة:", "en": "Please send an image:"},
    "padmin.userdefaults_invalid_watermark_upload": {
        "fa": "لطفاً لوگو را به‌صورت فایل PNG (نه عکس) ارسال کنید:",
        "ar": "يرجى إرسال الشعار كملف PNG (وليس كصورة):",
        "en": "Please send the logo as a PNG file (not a photo):",
    },
    "padmin.userdefaults_current_watermark_caption": {"fa": "واترمارک فعلی همین است:", "ar": "هذا هو الشعار الحالي:", "en": "This is the current watermark:"},
    "padmin.userdefaults_current_font_caption": {"fa": "فونت فعلی: {name}", "ar": "الخط الحالي: {name}", "en": "Current font: {name}"},
    "padmin.userdefaults_fonts_button": {"fa": "🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی", "ar": "🔤 الخطوط الافتراضية لمحتوى إنستغرام", "en": "🔤 Default Instagram content fonts"},
    "padmin.font_weight.bold": {"fa": "🔤 فونت ضخیم (تیترها)", "ar": "🔤 الخط العريض (العناوين)", "en": "🔤 Bold font (titles)"},
    "padmin.font_weight.medium": {"fa": "🔤 فونت میانی (زیرتیتر و آیتم‌ها)", "ar": "🔤 الخط المتوسط (العناوين الفرعية والعناصر)", "en": "🔤 Medium font (subtitles & items)"},
    "padmin.font_weight.regular": {"fa": "🔤 فونت نازک (شماره صفحه)", "ar": "🔤 الخط العادي (رقم الصفحة)", "en": "🔤 Regular font (page numbers)"},
    "padmin.userdefaults_font_replace_button": {"fa": "🔤 تغییر فونت", "ar": "🔤 تغيير الخط", "en": "🔤 Change font"},
    "padmin.userdefaults_ask_font_upload": {"fa": "فایل فونت جایگزین رو به‌صورت فایل (سند) با پسوند ttf. یا otf. بفرستید:", "ar": "أرسل ملف الخط البديل كملف (مستند) بامتداد ttf. أو otf.:", "en": "Send the replacement font as a file (document), with a .ttf or .otf extension:"},
    "padmin.userdefaults_invalid_font_upload": {"fa": "لطفاً فایل فونت رو به‌صورت سند (فایل) با پسوند ttf. یا otf. بفرستید — نه عکس یا متن.", "ar": "يرجى إرسال ملف الخط كمستند بامتداد ttf. أو otf. — ليس صورة أو نصًا.", "en": "Please send the font as a document with a .ttf or .otf extension — not a photo or text."},
    "padmin.menu.exit": {"fa": "🔙 خروج از پنل مدیریت", "ar": "🔙 الخروج من لوحة الإدارة", "en": "🔙 Exit admin panel"},
    "padmin.2fa.title": {"fa": "🔐 تأیید دومرحله‌ای (2FA)", "ar": "🔐 التحقق بخطوتين", "en": "🔐 Two-factor authentication (2FA)"},
    "padmin.2fa.status_on": {"fa": "وضعیت: فعال ✅", "ar": "الحالة: مفعّل ✅", "en": "Status: enabled ✅"},
    "padmin.2fa.status_off": {"fa": "وضعیت: غیرفعال ⛔️", "ar": "الحالة: غير مفعّل ⛔️", "en": "Status: disabled ⛔️"},
    "padmin.2fa.enable_button": {"fa": "فعال‌سازی 2FA", "ar": "تفعيل التحقق بخطوتين", "en": "Enable 2FA"},
    "padmin.2fa.disable_button": {"fa": "غیرفعال‌سازی 2FA", "ar": "إلغاء تفعيل التحقق بخطوتين", "en": "Disable 2FA"},
    "padmin.2fa.setup_instructions": {
        "fa": "یک اپلیکیشن Authenticator (مثل Google Authenticator یا Authy) روی گوشی نصب کنید، سپس این کد را به‌صورت دستی در آن وارد کنید:\n\n<code>{secret}</code>\n\nبعد از وارد کردن، کد ۶ رقمی نمایش‌داده‌شده در اپلیکیشن را همین‌جا برایم بفرستید.",
        "ar": "ثبّت تطبيق مصادقة (مثل Google Authenticator أو Authy) على هاتفك، ثم أدخل هذا الرمز يدويًا فيه:\n\n<code>{secret}</code>\n\nبعد الإدخال، أرسل لي الرمز المكوّن من 6 أرقام الظاهر في التطبيق.",
        "en": "Install an authenticator app (Google Authenticator, Authy, ...) on your phone, then enter this key into it manually:\n\n<code>{secret}</code>\n\nOnce added, send me the 6-digit code the app shows.",
    },
    "padmin.2fa.ask_code_disable": {"fa": "برای غیرفعال‌سازی، کد فعلی اپلیکیشن Authenticator را بفرستید:", "ar": "لإلغاء التفعيل، أرسل الرمز الحالي من تطبيق المصادقة:", "en": "To disable, send the current code from your authenticator app:"},
    "padmin.2fa.ask_code_verify": {"fa": "🔐 برای ادامه، کد اپلیکیشن Authenticator خود را بفرستید:", "ar": "🔐 للمتابعة، أرسل رمز تطبيق المصادقة الخاص بك:", "en": "🔐 To continue, send the code from your authenticator app:"},
    "padmin.2fa.invalid_code": {"fa": "کد نادرست است. دوباره تلاش کنید.", "ar": "الرمز غير صحيح. حاول مرة أخرى.", "en": "Invalid code. Please try again."},
    "padmin.2fa.enabled": {"fa": "2FA با موفقیت فعال شد ✅ از این پس هر بار ورود به پنل مدیریت، کد لازم است.", "ar": "تم تفعيل التحقق بخطوتين بنجاح ✅ سيُطلب منك الرمز في كل دخول للوحة الإدارة.", "en": "2FA enabled successfully ✅ You'll be asked for a code every time you open the admin panel."},
    "padmin.2fa.disabled": {"fa": "2FA غیرفعال شد.", "ar": "تم إلغاء تفعيل التحقق بخطوتين.", "en": "2FA disabled."},
    "padmin.2fa.verified": {"fa": "✅ تأیید شد.", "ar": "✅ تم التحقق.", "en": "✅ Verified."},

    # --- transfer bots (Transfer Protocol v1 client, bot/handlers/transfer_bots.py) ---
    "chsettings.transfer_button": {"fa": "🔁 ربات‌های انتقال", "ar": "🔁 بوتات النقل", "en": "🔁 Transfer bots"},
    "tb.menu_button": {"fa": "🔌 ربات‌های انتقال (پیام‌رسان‌های داخلی، واتس‌اپ)", "ar": "🔌 بوتات النقل (المراسلون الداخليون، واتساب)", "en": "🔌 Transfer bots (domestic messengers, WhatsApp)"},
    "tb.title": {"fa": "🔌 <b>ربات‌های انتقال</b>", "ar": "🔌 <b>بوتات النقل</b>", "en": "🔌 <b>Transfer bots</b>"},
    "tb.explainer": {"fa": "ربات‌های انتقال، ربات‌های مستقلی هستند که روی سرور خودتان نصب می‌شوند و پست‌ها را به بله، ایتا، روبیکا، سروش پلاس، آی‌گپ یا کانال واتس‌اپ می‌فرستند. بعد از اتصال، از تنظیمات هر کانال «🔁 ربات‌های انتقال» مقصدها را انتخاب کنید.", "ar": "بوتات النقل بوتات مستقلة تُثبَّت على خادمك وترسل المنشورات إلى بله وإيتا وروبيكا وسروش بلس وآي‌گپ أو قناة واتساب. بعد الربط اختر الوجهات من «🔁 بوتات النقل» في إعدادات كل قناة.", "en": "Transfer bots are standalone bots installed on your own server that send posts to Bale, Eitaa, Rubika, Soroush Plus, iGap or a WhatsApp channel. After pairing, choose destinations from each channel's “🔁 Transfer bots” settings."},
    "tb.empty": {"fa": "هنوز هیچ ربات انتقالی وصل نشده است.", "ar": "لم يتم ربط أي بوت نقل بعد.", "en": "No transfer bot is paired yet."},
    "tb.add_button": {"fa": "➕ اتصال ربات انتقال", "ar": "➕ ربط بوت نقل", "en": "➕ Pair a transfer bot"},
    "tb.feature_off": {"fa": "این امکان فعلاً توسط مدیر پلتفرم غیرفعال است.", "ar": "هذه الميزة معطلة حاليًا من قبل مدير المنصة.", "en": "This feature is currently disabled by the platform admin."},
    "tb.ask_url": {"fa": "آدرس ربات انتقال را بفرستید؛ همان «آدرس سرویس» که آن ربات در «🔌 ربات‌های متصل ← ➕ اتصال ربات جدید» نشان می‌دهد. مثال: <code>http://127.0.0.1:8080</code>", "ar": "أرسل عنوان بوت النقل؛ «عنوان الخدمة» الذي يعرضه ذلك البوت في «🔌 ربات‌های متصل ← ➕ اتصال ربات جدید». مثال: <code>http://127.0.0.1:8080</code>", "en": "Send the transfer bot's address: the “service address” that bot shows under “🔌 ربات‌های متصل → ➕ اتصال ربات جدید”. Example: <code>http://127.0.0.1:8080</code>"},
    "tb.url_invalid.scheme": {"fa": "آدرس باید با <code>http://</code> یا <code>https://</code> شروع شود. دوباره بفرستید.", "ar": "يجب أن يبدأ العنوان بـ <code>http://</code> أو <code>https://</code>. أرسله مجددًا.", "en": "The address must start with <code>http://</code> or <code>https://</code>. Send it again."},
    "tb.url_invalid.host": {"fa": "این آدرس معتبر نیست. دوباره بفرستید.", "ar": "هذا العنوان غير صالح. أرسله مجددًا.", "en": "That address isn't valid. Send it again."},
    "tb.url_invalid.credentials": {"fa": "آدرس نباید نام کاربری یا رمز داشته باشد. دوباره بفرستید.", "ar": "يجب ألا يحتوي العنوان على اسم مستخدم أو كلمة مرور. أرسله مجددًا.", "en": "The address must not contain a username or password. Send it again."},
    "tb.url_invalid.private": {"fa": "اتصال به آدرس‌های شبکه‌ی داخلی روی این سرور مجاز نیست. آدرس عمومی ربات انتقال را بفرستید.", "ar": "الربط بعناوين الشبكة الداخلية غير مسموح على هذا الخادم. أرسل العنوان العام لبوت النقل.", "en": "Internal-network addresses aren't allowed on this server. Send the transfer bot's public address."},
    "tb.ask_code": {"fa": "حالا «کد اتصال» یک‌بارمصرف را بفرستید (مثل <code>ABCD-EFGH-JKLM</code>). این کد ۱۰ دقیقه اعتبار دارد.", "ar": "الآن أرسل «رمز الربط» لمرة واحدة (مثل <code>ABCD-EFGH-JKLM</code>). صالح لمدة 10 دقائق.", "en": "Now send the one-time pairing code (like <code>ABCD-EFGH-JKLM</code>). It's valid for 10 minutes."},
    "tb.code_invalid": {"fa": "کد اتصال باید سه بخش چهارحرفی با خط تیره باشد، مثل <code>ABCD-EFGH-JKLM</code>.", "ar": "يجب أن يكون رمز الربط ثلاثة أجزاء من أربعة أحرف بشرطات، مثل <code>ABCD-EFGH-JKLM</code>.", "en": "The pairing code is three 4-character groups with dashes, like <code>ABCD-EFGH-JKLM</code>."},
    "tb.pairing": {"fa": "⏳ در حال اتصال...", "ar": "⏳ جارٍ الربط...", "en": "⏳ Pairing..."},
    "tb.paired": {"fa": "✅ به «{name}» وصل شد. حالا از تنظیمات هر کانال، «🔁 ربات‌های انتقال» را بزنید و مقصدها را انتخاب کنید.", "ar": "✅ تم الربط بـ «{name}». الآن اختر الوجهات من «🔁 بوتات النقل» في إعدادات كل قناة.", "en": "✅ Paired with “{name}”. Now open “🔁 Transfer bots” in a channel's settings to choose destinations."},
    "tb.detail": {"fa": "🔌 <b>{name}</b>\nآدرس: <code>{url}</code>", "ar": "🔌 <b>{name}</b>\nالعنوان: <code>{url}</code>", "en": "🔌 <b>{name}</b>\nAddress: <code>{url}</code>"},
    "tb.messengers": {"fa": "پیام‌رسان‌ها (✅ آماده، ⬜ هنوز در آن ربات تنظیم نشده): {list}", "ar": "المراسلون (✅ جاهز، ⬜ لم يُضبط بعد في ذلك البوت): {list}", "en": "Messengers (✅ ready, ⬜ not set up on that bot yet): {list}"},
    "tb.last_error": {"fa": "⚠️ آخرین خطای ارسال: {error}", "ar": "⚠️ آخر خطأ في الإرسال: {error}", "en": "⚠️ Last send error: {error}"},
    "tb.remove_button": {"fa": "🗑 قطع اتصال", "ar": "🗑 فصل الربط", "en": "🗑 Unpair"},
    "tb.remove_confirm": {"fa": "اتصال به «{name}» قطع شود؟ همه‌ی مقصدهای کانال‌ها روی این ربات هم برداشته می‌شوند. برای باطل شدن کلید، در خود آن ربات هم «🚫 قطع اتصال» را بزنید.", "ar": "هل تريد فصل الربط بـ «{name}»؟ ستُزال كل وجهات القنوات على هذا البوت أيضًا. لإبطال المفتاح اضغط «🚫 قطع اتصال» في ذلك البوت أيضًا.", "en": "Unpair “{name}”? Every channel destination on that bot is removed too. To revoke the key, also press “🚫 قطع اتصال” in that bot."},
    "tb.remove_confirm_button": {"fa": "✅ بله، قطع شود", "ar": "✅ نعم، افصل", "en": "✅ Yes, unpair"},
    "tb.removed": {"fa": "اتصال قطع شد.", "ar": "تم فصل الربط.", "en": "Unpaired."},
    "tb.service.domestic": {"fa": "پیام‌رسان‌های داخلی", "ar": "المراسلون الداخليون", "en": "Domestic messengers"},
    "tb.service.whatsapp": {"fa": "واتس‌اپ", "ar": "واتساب", "en": "WhatsApp"},
    "tb.err.invalid_code": {"fa": "❌ کد اتصال اشتباه، منقضی یا قبلاً استفاده شده است. در ربات انتقال یک کد تازه بسازید و دوباره بفرستید.", "ar": "❌ رمز الربط خاطئ أو منتهي أو مستخدم. أنشئ رمزًا جديدًا في بوت النقل وأرسله مجددًا.", "en": "❌ The pairing code is wrong, expired or already used. Create a new one in the transfer bot and send it again."},
    "tb.err.too_many_attempts": {"fa": "❌ تلاش‌های ناموفق زیاد بود. ۱۰ دقیقه بعد دوباره امتحان کنید.", "ar": "❌ محاولات فاشلة كثيرة. حاول بعد 10 دقائق.", "en": "❌ Too many failed attempts. Try again in 10 minutes."},
    "tb.err.unreachable": {"fa": "❌ ربات انتقال در دسترس نیست. آدرس را بررسی کنید و مطمئن شوید روشن است.", "ar": "❌ بوت النقل غير متاح. تحقق من العنوان وأنه يعمل.", "en": "❌ The transfer bot can't be reached. Check the address and that it's running."},
    "tb.err.bad_response": {"fa": "❌ این آدرس به یک ربات انتقال نمی‌رسد (پاسخ نامعتبر). آدرس را بررسی کنید.", "ar": "❌ هذا العنوان لا يصل إلى بوت نقل (استجابة غير صالحة). تحقق من العنوان.", "en": "❌ That address doesn't lead to a transfer bot (invalid response). Check the address."},
    "tb.err.unauthorized": {"fa": "❌ ربات انتقال این اتصال را نمی‌پذیرد (کلید باطل شده). اتصال را حذف و دوباره وصل کنید.", "ar": "❌ بوت النقل يرفض هذا الربط (المفتاح ملغى). احذف الربط وأعد الربط.", "en": "❌ The transfer bot rejects this connection (key revoked). Remove it and pair again."},
    "tb.err.messenger_not_configured": {"fa": "❌ این پیام‌رسان هنوز در ربات انتقال تنظیم نشده است.", "ar": "❌ هذا المراسل لم يُضبط بعد في بوت النقل.", "en": "❌ That messenger isn't set up on the transfer bot yet."},
    "tb.err.invalid_destination": {"fa": "❌ شناسه‌ی مقصد پذیرفته نشد: {error}", "ar": "❌ لم يُقبل معرّف الوجهة: {error}", "en": "❌ The destination id was rejected: {error}"},
    "tb.err.other": {"fa": "❌ خطای ربات انتقال: {error}", "ar": "❌ خطأ بوت النقل: {error}", "en": "❌ Transfer bot error: {error}"},
    "chtb.title": {"fa": "🔁 <b>ربات‌های انتقال کانال «{channel}»</b>\nهر پستی که در این کانال منتشر می‌شود، به این مقصدها هم فرستاده می‌شود.", "ar": "🔁 <b>بوتات النقل للقناة «{channel}»</b>\nكل منشور في هذه القناة يُرسل إلى هذه الوجهات أيضًا.", "en": "🔁 <b>Transfer bots for “{channel}”</b>\nEvery post published in this channel is also sent to these destinations."},
    "chtb.has_links": {"fa": "برای برداشتن یک مقصد، روی آن بزنید.", "ar": "اضغط على وجهة لإزالتها.", "en": "Tap a destination to remove it."},
    "chtb.empty": {"fa": "هنوز مقصدی انتخاب نشده است.", "ar": "لم تُختر أي وجهة بعد.", "en": "No destination chosen yet."},
    "chtb.add_button": {"fa": "➕ افزودن مقصد", "ar": "➕ إضافة وجهة", "en": "➕ Add destination"},
    "chtb.expired": {"fa": "این دکمه دیگر معتبر نیست؛ دوباره از تنظیمات کانال شروع کنید.", "ar": "هذا الزر لم يعد صالحًا؛ ابدأ من إعدادات القناة مجددًا.", "en": "This button has expired; start again from the channel's settings."},
    "chtb.unlinked": {"fa": "«{name}» برداشته شد.", "ar": "تمت إزالة «{name}».", "en": "Removed “{name}”."},
    "chtb.no_connections": {"fa": "اول از «🔄 پیام‌رسان‌های داخلی ← 🔌 ربات‌های انتقال» یک ربات انتقال وصل کنید.", "ar": "اربط أولاً بوت نقل من «🔄 المراسلون الداخليون ← 🔌 بوتات النقل».", "en": "First pair a transfer bot from “🔄 Internal messengers → 🔌 Transfer bots”."},
    "chtb.pick_connection": {"fa": "کدام ربات انتقال؟", "ar": "أي بوت نقل؟", "en": "Which transfer bot?"},
    "chtb.pick_destination": {"fa": "مقصدهای «{name}»: یکی را انتخاب کنید یا مقصد جدید بسازید.", "ar": "وجهات «{name}»: اختر واحدة أو أنشئ وجهة جديدة.", "en": "Destinations on “{name}”: pick one or create a new one."},
    "chtb.no_destinations": {"fa": "این ربات هنوز مقصدی برای دستیار ندارد.", "ar": "لا توجد وجهات لهذا البوت بعد.", "en": "This bot has no destinations for this assistant yet."},
    "chtb.new_button": {"fa": "➕ مقصد جدید در این ربات", "ar": "➕ وجهة جديدة في هذا البوت", "en": "➕ New destination on this bot"},
    "chtb.linked": {"fa": "✅ «{name}» به این کانال اضافه شد.", "ar": "✅ تمت إضافة «{name}» إلى هذه القناة.", "en": "✅ “{name}” added to this channel."},
    "chtb.no_messengers": {"fa": "در این ربات انتقال هنوز هیچ پیام‌رسانی آماده نیست. اول در منوی خود آن ربات، بخش «🔑 پیام‌رسان‌ها» را تنظیم کنید.", "ar": "لا يوجد مراسل جاهز في بوت النقل هذا بعد. اضبط «🔑 پیام‌رسان‌ها» في قائمة ذلك البوت أولاً.", "en": "No messenger is ready on this transfer bot yet. Set up “🔑 پیام‌رسان‌ها” in that bot's own menu first."},
    "chtb.pick_messenger": {"fa": "مقصد در کدام پیام‌رسان است؟", "ar": "في أي مراسل الوجهة؟", "en": "Which messenger is the destination on?"},
    "chtb.ask_name": {"fa": "یک نام کوتاه برای این مقصد بفرستید (حداکثر ۱۰۰ نویسه).", "ar": "أرسل اسمًا قصيرًا لهذه الوجهة (100 حرف كحد أقصى).", "en": "Send a short name for this destination (max 100 characters)."},
    "chtb.ask_chat_id": {"fa": "شناسه یا لینک مقصد در {messenger} را بفرستید.\n\n{hint}", "ar": "أرسل معرّف أو رابط الوجهة في {messenger}.\n\n{hint}", "en": "Send the destination's id or link on {messenger}.\n\n{hint}"},
    "chtb.creating": {"fa": "⏳ در حال ساخت مقصد و ارسال پیام آزمایشی...", "ar": "⏳ جارٍ إنشاء الوجهة وإرسال رسالة تجريبية...", "en": "⏳ Creating the destination and sending a test message..."},
    "chtb.test_failed": {"fa": "⚠️ مقصد ساخته شد ولی پیام آزمایشی نرسید: {error}", "ar": "⚠️ أُنشئت الوجهة لكن الرسالة التجريبية لم تصل: {error}", "en": "⚠️ The destination was created but the test message failed: {error}"},
    "chtb.link_anyway_button": {"fa": "🔗 با این حال اضافه شود", "ar": "🔗 أضفها على أي حال", "en": "🔗 Add it anyway"},
    "chtb.discard_button": {"fa": "🗑 انصراف و حذف مقصد", "ar": "🗑 إلغاء وحذف الوجهة", "en": "🗑 Cancel and delete it"},
    "chtb.discarded": {"fa": "لغو شد.", "ar": "تم الإلغاء.", "en": "Cancelled."},

    # --- start/stop notice to platform admins (bot/lifecycle.py) ---
    "lifecycle.started": {"fa": "✅ {name} روشن شد.", "ar": "✅ {name} يعمل الآن.", "en": "✅ {name} is up."},
    "lifecycle.unclean": {
        "fa": "⚠️ دفعه‌ی قبل ربات ناگهانی خاموش شده بود (قطع برق، کرش یا خاموشی سخت سرور).",
        "ar": "⚠️ في المرة السابقة توقف البوت فجأة (انقطاع الكهرباء أو انهيار أو إيقاف قسري للخادم).",
        "en": "⚠️ Last time the bot stopped abruptly (power cut, crash or hard server shutdown).",
    },
    "lifecycle.report_header": {
        "fa": "🧾 گزارش راه‌اندازی — {date} ساعت {time} · نسخه {version}",
        "ar": "🧾 تقرير التشغيل — {date} الساعة {time} · الإصدار {version}",
        "en": "🧾 Startup report — {date} at {time} · version {version}",
    },
    "lifecycle.tools_header": {"fa": "🧰 ابزارها و امکانات در دسترس:", "ar": "🧰 الأدوات والميزات المتاحة:", "en": "🧰 Available tools and features:"},
    "lifecycle.tool_ok": {"fa": "• {name} ✅", "ar": "• {name} ✅", "en": "• {name} ✅"},
    "lifecycle.tool_warn": {"fa": "• {name} ⚠️ {why}", "ar": "• {name} ⚠️ {why}", "en": "• {name} ⚠️ {why}"},
    "lifecycle.counts": {
        "fa": "• کاربران: {users} · فضاهای کاری: {workspaces} · اشتراک فعال: {subscriptions} · کانال‌های فعال: {channels} · صف انتشار: {queued}",
        "ar": "• المستخدمون: {users} · مساحات العمل: {workspaces} · الاشتراكات النشطة: {subscriptions} · القنوات النشطة: {channels} · قائمة النشر: {queued}",
        "en": "• Users: {users} · workspaces: {workspaces} · active subscriptions: {subscriptions} · active channels: {channels} · publish queue: {queued}",
    },
    "lifecycle.tool.bot": {"fa": "ربات تلگرام (دریافت پیام و پنل)", "ar": "بوت تيليجرام (استقبال الرسائل واللوحة)", "en": "Telegram bot (updates and panel)"},
    "lifecycle.tool.db": {"fa": "پایگاه داده", "ar": "قاعدة البيانات", "en": "Database"},
    "lifecycle.tool.redis": {"fa": "صف کارها و انتشار زمان‌بندی‌شده (Redis)", "ar": "قائمة المهام والنشر المجدول (Redis)", "en": "Job queue and scheduled publishing (Redis)"},
    "lifecycle.tool.payments": {"fa": "پرداخت خودکار کارت‌به‌کارت", "ar": "الدفع التلقائي من بطاقة إلى بطاقة", "en": "Automatic card-to-card payments"},
    "lifecycle.tool.transfer": {"fa": "ربات‌های انتقال (پیام‌رسان‌های داخلی/واتس‌اپ)", "ar": "بوتات النقل (المراسلون الداخليون/واتساب)", "en": "Transfer bots (domestic messengers/WhatsApp)"},
    "lifecycle.tool.access": {"fa": "دسترسی کاربران", "ar": "وصول المستخدمين", "en": "User access"},
    "lifecycle.tool.rubika": {"fa": "اتصال به روبیکا", "ar": "الربط مع روبيكا", "en": "Rubika link"},
    "lifecycle.tool.bale": {"fa": "اتصال به بله", "ar": "الربط مع بله", "en": "Bale link"},
    "lifecycle.tool.eitaa": {"fa": "اتصال به ایتا", "ar": "الربط مع إيتا", "en": "Eitaa link"},
    "lifecycle.tool.soroush": {"fa": "اتصال به سروش پلاس", "ar": "الربط مع سروش بلس", "en": "Soroush Plus link"},
    "lifecycle.tool.igap": {"fa": "اتصال به آیگپ", "ar": "الربط مع آيگپ", "en": "iGap link"},
    "lifecycle.why.db_down": {"fa": "وصل نمی‌شود: {error}", "ar": "لا يتصل: {error}", "en": "not reachable: {error}"},
    "lifecycle.why.redis_down": {
        "fa": "Redis در دسترس نیست؛ صف انتشار کار نمی‌کند — سرویس redis را بررسی کنید (help/TROUBLESHOOTING.md)",
        "ar": "Redis غير متاح؛ قائمة النشر لا تعمل — تحقق من خدمة redis (help/TROUBLESHOOTING.md)",
        "en": "Redis is not reachable; the publish queue is not working — check the redis service (help/TROUBLESHOOTING.md)",
    },
    "lifecycle.why.no_token": {
        "fa": "توکن تنظیم نشده — {env} را در فایل .env سرور پر کنید",
        "ar": "الرمز غير مضبوط — املأ {env} في ملف .env على الخادم",
        "en": "no token — fill {env} in the server's .env file",
    },
    "lifecycle.why.flag_off": {
        "fa": "در تنظیمات پلتفرم خاموش است (قابلیت {key})",
        "ar": "معطّل في إعدادات المنصة (الميزة {key})",
        "en": "turned off in platform settings (feature {key})",
    },
    "lifecycle.why.gateway": {
        "fa": "توکن درگاه تنظیم نشده — پنل مدیریت ← 💳 پرداخت‌های در انتظار ← 🔑 تنظیم توکن درگاه پرداخت",
        "ar": "رمز البوابة غير مضبوط — لوحة الإدارة ← 💳 المدفوعات قيد المراجعة ← 🔑 ضبط رمز بوابة الدفع",
        "en": "gateway token not set — admin panel → 💳 Pending payments → 🔑 Set payment gateway token",
    },
    "lifecycle.why.maintenance": {
        "fa": "حالت تعمیر روشن است و کاربران عادی مسدودند — پنل مدیریت ← 🚦 وضعیت ربات",
        "ar": "وضع الصيانة مفعّل والمستخدمون العاديون محجوبون — لوحة الإدارة ← 🚦 حالة البوت",
        "en": "maintenance mode is on and regular users are blocked — admin panel → 🚦 Bot status",
    },
    "lifecycle.fsub_on": {"fa": "📢 عضویت اجباری: {count} کانال", "ar": "📢 الاشتراك الإلزامي: {count} قناة", "en": "📢 Mandatory membership: {count} channel(s)"},
    "lifecycle.fsub_off": {"fa": "📢 عضویت اجباری: خاموش", "ar": "📢 الاشتراك الإلزامي: معطّل", "en": "📢 Mandatory membership: off"},
    "lifecycle.fsub_empty": {
        "fa": "📢 عضویت اجباری: خاموش (هیچ کانال فعالی ثبت نشده — پنل مدیریت ← 🔒 عضویت اجباری)",
        "ar": "📢 الاشتراك الإلزامي: معطّل (لا توجد قناة نشطة — لوحة الإدارة ← 🔒 الاشتراك الإلزامي)",
        "en": "📢 Mandatory membership: off (no active channel — admin panel → 🔒 Mandatory membership)",
    },
    "lifecycle.backup": {"fa": "🗄 بکاپ به @ai_gozaresh_bot: {state} ({detail})", "ar": "🗄 النسخ الاحتياطي إلى @ai_gozaresh_bot: {state} ({detail})", "en": "🗄 Backup to @ai_gozaresh_bot: {state} ({detail})"},
    "lifecycle.backup_on": {"fa": "روشن", "ar": "مفعّل", "en": "on"},
    "lifecycle.backup_off": {"fa": "خاموش", "ar": "معطّل", "en": "off"},
    "lifecycle.backup_last": {"fa": "آخرین بکاپ {when}", "ar": "آخر نسخة {when}", "en": "last backup {when}"},
    "lifecycle.backup_never": {"fa": "هنوز بکاپی نرفته", "ar": "لم تُرسل أي نسخة بعد", "en": "no backup sent yet"},
    "lifecycle.backup_not_connected": {"fa": "سرور وصل نشده", "ar": "الخادم غير متصل", "en": "server not connected"},
    "lifecycle.backup_error": {"fa": "خطا: {error}", "ar": "خطأ: {error}", "en": "error: {error}"},
    "lifecycle.manage": {"fa": "برای مدیریت /start بزنید.", "ar": "للإدارة اضغط /start.", "en": "Tap /start to manage."},
    "lifecycle.stopped": {
        "fa": "⏹ {name} خاموش شد.\nعلت: ری‌استارت، به‌روزرسانی یا خاموش شدن سرور. وقتی دوباره روشن شد خبر می‌دهم.",
        "ar": "⏹ {name} توقف.\nالسبب: إعادة تشغيل أو تحديث أو إيقاف الخادم. سأخبرك عندما يعود.",
        "en": "⏹ {name} stopped.\nReason: restart, update or server shutdown. I will tell you when it is back.",
    },

    # --- platform admin: backup & report switch (platform_admin/report_backup.py) ---
    "padmin.menu.report_backup": {"fa": "🗄 بکاپ و گزارش", "ar": "🗄 النسخ الاحتياطي والتقارير", "en": "🗄 Backup & reports"},
    "rb.title": {
        "fa": "🗄 <b>بکاپ و گزارش</b>\nبکاپ این ربات را سرور (نه خود ربات) به @ai_gozaresh_bot می‌فرستد؛ اینجا فقط روشن/خاموش کردن و «همین حالا» است.\n\n{state}\n{status}",
        "ar": "🗄 <b>النسخ الاحتياطي والتقارير</b>\nيرسل الخادم (وليس البوت نفسه) النسخ الاحتياطية لهذا البوت إلى @ai_gozaresh_bot؛ هنا فقط التشغيل/الإيقاف و«الآن».\n\n{state}\n{status}",
        "en": "🗄 <b>Backup & reports</b>\nThe server (not the bot itself) sends this bot's backups to @ai_gozaresh_bot; here you only switch it on/off or ask for one now.\n\n{state}\n{status}",
    },
    "rb.state_on": {"fa": "وضعیت: ✅ روشن", "ar": "الحالة: ✅ مفعّل", "en": "State: ✅ on"},
    "rb.state_off": {
        "fa": "وضعیت: ⬜ خاموش — سرور تا روشن شدن دوباره هیچ بکاپی نمی‌فرستد.",
        "ar": "الحالة: ⬜ معطّل — لن يرسل الخادم أي نسخة حتى إعادة التفعيل.",
        "en": "State: ⬜ off — the server sends no backup until it is switched back on.",
    },
    "rb.toggle_on": {"fa": "✅ ارسال بکاپ و گزارش به @ai_gozaresh_bot", "ar": "✅ إرسال النسخ والتقارير إلى @ai_gozaresh_bot", "en": "✅ Send backups and reports to @ai_gozaresh_bot"},
    "rb.toggle_off": {"fa": "⬜ ارسال بکاپ و گزارش به @ai_gozaresh_bot", "ar": "⬜ إرسال النسخ والتقارير إلى @ai_gozaresh_bot", "en": "⬜ Send backups and reports to @ai_gozaresh_bot"},
    "rb.send_now": {"fa": "📤 ارسال بکاپ همین حالا", "ar": "📤 إرسال نسخة الآن", "en": "📤 Send a backup now"},
    "rb.status_missing": {
        "fa": "⚠️ سرور هنوز به ربات گزارش وصل نشده — راهنما: {page}",
        "ar": "⚠️ الخادم لم يتصل ببوت التقارير بعد — الدليل: {page}",
        "en": "⚠️ The server is not connected to the report bot yet — guide: {page}",
    },
    "rb.status_ok": {
        "fa": "✅ آخرین بکاپ: {last} ({reason})\nآخرین بررسی سرور: {checked}",
        "ar": "✅ آخر نسخة: {last} ({reason})\nآخر فحص للخادم: {checked}",
        "en": "✅ Last backup: {last} ({reason})\nLast server check: {checked}",
    },
    "rb.status_never": {
        "fa": "⏳ سرور وصل است ولی هنوز بکاپی نفرستاده. آخرین بررسی سرور: {checked}",
        "ar": "⏳ الخادم متصل لكنه لم يرسل أي نسخة بعد. آخر فحص: {checked}",
        "en": "⏳ The server is connected but has not sent a backup yet. Last check: {checked}",
    },
    "rb.status_error": {
        "fa": "❌ آخرین تلاش ناموفق بود: {error}\nآخرین بررسی سرور: {checked}",
        "ar": "❌ فشلت آخر محاولة: {error}\nآخر فحص للخادم: {checked}",
        "en": "❌ The last attempt failed: {error}\nLast server check: {checked}",
    },
    "rb.toggled_on": {"fa": "✅ ارسال بکاپ روشن شد.", "ar": "✅ تم تفعيل الإرسال.", "en": "✅ Backups switched on."},
    "rb.toggled_off": {"fa": "⬜ ارسال بکاپ خاموش شد.", "ar": "⬜ تم إيقاف الإرسال.", "en": "⬜ Backups switched off."},
    "rb.send_now_queued": {
        "fa": "📤 درخواست ثبت شد؛ سرور ظرف چند ثانیه بکاپ را به @ai_gozaresh_bot می‌فرستد.",
        "ar": "📤 تم تسجيل الطلب؛ سيرسل الخادم النسخة إلى @ai_gozaresh_bot خلال ثوانٍ.",
        "en": "📤 Request saved; the server sends the backup to @ai_gozaresh_bot within seconds.",
    },
    "rb.write_failed": {
        "fa": "❌ فایل تنظیم بکاپ ذخیره نشد ({error}). پوشه‌ی data روی سرور باید قابل نوشتن باشد.",
        "ar": "❌ تعذّر حفظ ملف الإعداد ({error}). يجب أن يكون مجلد data على الخادم قابلاً للكتابة.",
        "en": "❌ Could not save the backup switch file ({error}). The data folder on the server must be writable.",
    },

    # --- force subscription: broken channel, feature switch, delete confirm, live validation ---
    "fsub.broken_channel_alert": {
        "fa": "⚠️ عضویت اجباری: ربات دیگر نمی‌تواند عضویت کانال «{title}» (<code>{chat_id}</code>) را بررسی کند، پس فعلاً از آن رد می‌شود تا کاربران قفل نشوند.\nتلگرام گفت: <code>{error}</code>\nربات را دوباره ادمین آن کانال کنید یا کانال را از پنل مدیریت ← 🔒 عضویت اجباری حذف کنید.",
        "ar": "⚠️ الاشتراك الإلزامي: لم يعد البوت قادرًا على التحقق من قناة «{title}» (<code>{chat_id}</code>)، لذا يتم تجاوزها مؤقتًا حتى لا يُحجب المستخدمون.\nقال تيليجرام: <code>{error}</code>\nاجعل البوت مشرفًا في القناة مجددًا أو احذفها من لوحة الإدارة ← 🔒 الاشتراك الإلزامي.",
        "en": "⚠️ Mandatory membership: the bot can no longer check channel “{title}” (<code>{chat_id}</code>), so it is skipped for now to avoid locking users out.\nTelegram said: <code>{error}</code>\nMake the bot an admin there again or remove the channel in admin panel → 🔒 Mandatory membership.",
    },
    "padmin.fsub_feature_on": {"fa": "✅ عضویت اجباری روشن است (زدن = خاموش)", "ar": "✅ الاشتراك الإلزامي مفعّل (اضغط للإيقاف)", "en": "✅ Mandatory membership is on (tap to turn off)"},
    "padmin.fsub_feature_off": {"fa": "⬜ عضویت اجباری خاموش است (زدن = روشن)", "ar": "⬜ الاشتراك الإلزامي معطّل (اضغط للتفعيل)", "en": "⬜ Mandatory membership is off (tap to turn on)"},
    "padmin.fsub_delete_confirm": {
        "fa": "کانال «{title}» از عضویت اجباری حذف شود؟",
        "ar": "هل تريد حذف «{title}» من الاشتراك الإلزامي؟",
        "en": "Remove “{title}” from mandatory membership?",
    },
    "padmin.fsub_bot_not_admin": {
        "fa": "❌ ربات در این کانال/گروه ادمین نیست (وضعیت: {status}). اول ربات را ادمین کنید، بعد دوباره شناسه را بفرستید.",
        "ar": "❌ البوت ليس مشرفًا في هذه القناة/المجموعة (الحالة: {status}). اجعله مشرفًا أولاً ثم أرسل المعرف مجددًا.",
        "en": "❌ The bot is not an admin of this channel/group (status: {status}). Make it an admin first, then send the id again.",
    },
    "padmin.fsub_chat_unreachable": {
        "fa": "❌ تلگرام این کانال/گروه را پیدا نکرد یا ربات عضو آن نیست:\n<code>{error}</code>\nیک پست از کانال را فوروارد کنید، یا @یوزرنیم، شناسه‌ی -100… یا لینک t.me بفرستید.",
        "ar": "❌ لم يجد تيليجرام هذه القناة/المجموعة أو البوت ليس عضوًا فيها:\n<code>{error}</code>\nأعد توجيه منشور من القناة، أو أرسل @اسم_المستخدم أو معرف -100… أو رابط t.me.",
        "en": "❌ Telegram could not find this channel/group or the bot is not in it:\n<code>{error}</code>\nForward a post from the channel, or send @username, a -100… id or a t.me link.",
    },
}


def all_variants(key: str) -> list[str]:
    """Every language's rendering of a static (no-placeholder) key — used to
    match an incoming Reply Keyboard button press regardless of which
    language it was rendered in (robust to a stale keyboard right after a
    language switch).
    """
    entry = TRANSLATIONS.get(key, {})
    return list(entry.values())


def t(key: str, lang: str | None = None, **kwargs) -> str:
    entry = TRANSLATIONS.get(key)
    if entry is None:
        return key
    lang = lang if lang in SUPPORTED_LANGUAGES else DEFAULT_LANGUAGE
    text = entry.get(lang) or entry.get(DEFAULT_LANGUAGE) or next(iter(entry.values()))
    return text.format(**kwargs) if kwargs else text
