# دليل النشر والتحديث — غصن (D-166)

> الهدف: نسخة تجريبية على `ghusn.store` من خادم Hostinger KVM2، تُحدَّث بعد كل دمج.
> أسماء الأزرار في Coolify وCloudflare قد تختلف قليلاً بين الإصدارات؛ الخطوات نفسها.
> الأسماء هنا من النشر الفعلي الأول (نوفمبر 2026): **Coolify 4.7**، قالب Hostinger، ونطاق مشترى من Hostinger.

**قواعد ذهبية**
- لا تصوّر شاشة فيها كلمة سر أو مفتاح أو `DATABASE_URL`. إن حدث، غيّر القيمة.
- Cloudflare: **Full (strict)** و**Always Use HTTPS: Off** دائماً (السبب في الخطوة 10).
- على الخادم: لا `db:seed` بعد أول مرة، ولا `db:fresh` ولا `db:demo` أبداً.

## الصورة الكاملة

```
العميل ← Cloudflare (DNS + SSL + حماية) ← خادم KVM2 (Ubuntu 24.04)
                                              └─ Coolify
                                                  ├─ Traefik (HTTPS، يوجّه ghusn.store للتطبيق)
                                                  ├─ التطبيق (Docker من Dockerfile في المستودع)
                                                  │    └─ مجلد دائم /data/uploads (الصور وإشعارات بنكك)
                                                  └─ PostgreSQL 16 (+ نسخ احتياطي مجدول)
```

- **كل نشر:** Coolify يسحب `main` من GitHub ← يبني الصورة ← عند التشغيل تُطبَّق الترحيلات (`prisma migrate deploy`) ← يعمل التطبيق ← يُفحص `/api/health` ← يُوجَّه إليه الزوار.
- النظام والمتجر تطبيق واحد على نفس النطاق: المتجر `https://ghusn.store` والنظام `https://ghusn.store/admin` ونقطة البيع `/pos`.

---

## أ. الإعداد لأول مرة

### 1) تجهيز الخادم (Hostinger)
1. hPanel ← VPS ← **OS & Panel** ← **Operating System** ← تبويب التطبيقات ← **Coolify** (Ubuntu 24.04 + Coolify مثبّت). هذا ما استخدمناه — **يغنيك عن الخطوة 2**.
2. عيّن كلمة مرور root قوية (أو أضف مفتاح SSH من جهازك — أفضل). لا تحفظها في صورة.
3. انسخ **عنوان IP** للخادم.
4. hPanel ← VPS ← **Firewall**: اسمح بالمنافذ `22` (SSH) و`80` و`443` و`8000` (لوحة Coolify مؤقتاً — يُغلق بعد ربط اللوحة بنطاق، انظر «تأمين لوحة Coolify»).

### 2) تثبيت Coolify (فقط إن لم تستخدم القالب)
من Terminal على الماك:
```bash
ssh root@IP_الخادم
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
```
في الحالتين: افتح `http://IP_الخادم:8000` وأنشئ حساب المدير (بريدك وكلمة مرور قوية). اختر **localhost** خادماً عند السؤال.

### 3) النطاق على Cloudflare
1. أنشئ حساباً مجانياً على cloudflare.com ← **Add a site** ← `ghusn.store` ← الخطة Free.
2. Cloudflare يعطيك **خادمَي أسماء** (nameservers). ادخل لوحة الجهة التي اشتريت منها النطاق — عندنا **Hostinger**: hPanel ← Domains ← `ghusn.store` ← **DNS / Nameservers** ← **Change nameservers** ← ضع الاثنين مكان الحاليين.
   > لماذا Cloudflare والنطاق من Hostinger؟ حماية من الهجمات، تسريع، إخفاء IP الخادم، وتخزين الصور لاحقاً (R2). Hostinger يبقى مسجّل النطاق فقط.
3. انتظر حتى تظهر الحالة **Active** في Cloudflare (دقائق إلى ساعات).
4. Cloudflare ← DNS ← Records، أضف:

| Type | Name | Content | Proxy |
|---|---|---|---|
| A | `@` | IP الخادم | **DNS only** (رمادي) مؤقتاً |
| CNAME | `www` | `ghusn.store` | **DNS only** (رمادي) مؤقتاً |

5. Cloudflare ← SSL/TLS ← Overview: **Full** مؤقتاً (يصبح **Full (strict)** في الخطوة 10 بعد التأكد من الشهادة).
6. Cloudflare ← SSL/TLS ← Edge Certificates ← **Always Use HTTPS: Off** — واتركه هكذا دائماً.

> الرمادي أولاً حتى يصدر Coolify شهادة SSL بلا عوائق؛ نحوّله للبرتقالي في الخطوة 10.

### 4) ربط GitHub بـ Coolify
1. Coolify ← **Integrations** ← **Sources** (في إصدارات أقدم: **Sources** مباشرة) ← **+ Add** ← **GitHub App** ← الاسم `ghusn-github` ← اتبع الخطوات حتى GitHub.
2. عند التثبيت في GitHub اختر **Only select repositories** ← `basil-42/ghusn`.
3. في إعدادات الـ Source بعد العودة: أطفئ **Preview Deployments** (لا نريد نسخة تُبنى لكل طلب دمج — تستهلك الخادم).

### 5) قاعدة البيانات
1. Coolify ← **Projects** ← **+ Add** ← الاسم `غصن` ← بيئة `production`.
2. داخلها **+ New** ← **PostgreSQL** ← الإصدار **16** ← الاسم `ghusn-db` ← **Start**.
3. انسخ **Postgres URL (internal)** — يبدأ بـ `postgres://...@ghusn-db...:5432/...` (للخطوة 7).
4. تبويب **Backups** ← فعّل جدولاً يومياً (مثلاً `0 3 * * *`). الوجهة الخارجية (Backblaze B2) في القسم ج.

### 6) التطبيق
1. في نفس المشروع **+ New** ← **Git Repository (with GitHub App)** (اسمها في إصدارات أقدم: Private Repository (with GitHub App)) ← `ghusn-github` ← `basil-42/ghusn` ← الفرع `main`.
2. **Build Pack: Dockerfile** ← ⚠️ Coolify يكتشف `docker-compose.yml` ويختار **Docker Compose** تلقائياً — هذا خطأ (ذلك الملف لقاعدة البيانات المحلية على الماك فقط). غيّره إلى **Dockerfile**.
3. **Ports Exposes:** `3000`.
4. **Domains:** احذف النطاق المؤقت (`…sslip.io`) وأضف `https://ghusn.store` و`https://www.ghusn.store` (في 4.7 حقل لكل نطاق: البروتوكول `https` وحده والنطاق وحده). اختر **Redirect to non-www** حتى يتحوّل `www` إلى `ghusn.store`.
5. **Advanced** ← **Auto Deploy** اختياري: مفعّل = ينشر عند كل دمج في `main`؛ مطفأ = تنشر أنت بـ **Redeploy** متى شئت (هذا ما نستخدمه أثناء التجربة).

### 7) متغيرات البيئة
التطبيق ← **Environment Variables** (اترك «Build Variable» غير مفعّل).

الأسهل: **Developer View** ← الصق الأسطر بصيغة `KEY=value` (سطر لكل متغير، بلا مسافات حول `=`) ← **Save** **قبل** الرجوع للعرض العادي (تغيير العرض قبل الحفظ يضيّع ما كتبته). انتبه:
- ضع القيمة الحقيقية، لا النص الإرشادي العربي من هذا الجدول.
- الرابط الطويل يجب أن يبقى في سطر واحد.
- فعّل **Hide all values** (أو ما يماثلها) حتى لا تظهر القيم في السجلات واللقطات.

| المتغير | القيمة |
|---|---|
| `DATABASE_URL` | الرابط الداخلي من الخطوة 5 |
| `APP_URL` | `https://ghusn.store` |
| `BETTER_AUTH_URL` | `https://ghusn.store` |
| `BETTER_AUTH_SECRET` | على الماك: `openssl rand -base64 32 \| tr -d '\n' \| pbcopy` (يُنسخ دون أن يظهر) ثم الصق. تغييره يُخرج الجميع من حساباتهم فقط — غيّره إن انكشف |
| `MAPTILER_KEY` | اختياري — طبقة القمر الصناعي (D-164) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | اختياري — إشعارات الجوال (`pnpm push:keys` على الماك ينشئها) |
| `UMAMI_SCRIPT_URL` / `UMAMI_WEBSITE_ID` | اختياري — قياس الزيارات (القسم و) |

`UPLOAD_DIR=/data/uploads` و`CHROMIUM_PATH` مضبوطان في الصورة نفسها.

### 8) مجلد الصور الدائم
التطبيق ← **Persistent Storage** ← **+ Add** ← Volume: الاسم `ghusn-uploads`، **Destination Path:** `/data/uploads`.
> بدونه تضيع صور المنتجات وإشعارات بنكك عند كل تحديث.

### 9) أول نشر
1. **Deploy** وتابع **Logs** — البناء يأخذ 5–10 دقائق أول مرة.
2. عند النجاح تظهر الحالة **Running (healthy)**.
3. التطبيق ← **Terminal** (داخل حاوية التطبيق)، مرة واحدة فقط:
```bash
pnpm db:seed        # العملات، المحافظ، الأقسام التسعة
pnpm owner:setup    # اسمك ورقم هاتفك وكلمة المرور للدخول (تظهر نجوماً، وتُكتب مرتين)
```
> `owner:setup` يصلح أيضاً لتغيير كلمة سر المالك أو استعادة الدخول لاحقاً — ويُنهي كل الجلسات القديمة.
> لا تشغّل `db:seed` مرة ثانية بعد تعديل الأقسام (يعيد أسماءها وترتيبها). ولا `db:fresh` أو `db:demo` على الخادم أبداً.

### 10) التحقق، الشهادة، والتحويل للبرتقالي
1. افتح `https://ghusn.store` و`https://ghusn.store/login` و`https://ghusn.store/api/health` (يجب `{"ok":true}`).
2. Cloudflare ← DNS ← حوّل السجلين إلى **Proxied** (برتقالي) ← تأكد أن الموقع ما زال يعمل.
3. **تحقق أن الخادم يملك شهادة Let's Encrypt** (من Terminal على الماك، لكل نطاق):
```bash
openssl s_client -connect IP_الخادم:443 -servername ghusn.store </dev/null 2>/dev/null | openssl x509 -noout -issuer -subject -dates
openssl s_client -connect IP_الخادم:443 -servername www.ghusn.store </dev/null 2>/dev/null | openssl x509 -noout -issuer -subject
```
   - `issuer` فيه **Let's Encrypt** ← ممتاز.
   - `issuer` = **TRAEFIK DEFAULT CERT** ← الشهادة لم تصدر: تأكد أن **Always Use HTTPS: Off**، ثم Coolify ← Servers ← localhost ← **Proxy** ← **Restart Proxy**، وانتظر دقيقتين وأعد الفحص. إن بقيت: Proxy ← **Logs** وابحث عن `acme`.
4. Cloudflare ← SSL/TLS ← Overview ← **Full (strict)** ← تأكد أن الروابط الثلاثة تعمل.

> **لماذا Always Use HTTPS: Off؟** Let's Encrypt يتحقق من النطاق بزيارة رابط عبر `http`. هذا الخيار يجعل Cloudflare يحوّل الزيارة إلى `https` قبل أن تصل إلى Coolify، فيفشل الإصدار — ثم التجديد كل شهرين. لا خسارة في إطفائه: Coolify نفسه يحوّل الزوار من `http` إلى `https`.

### 11) الضبط داخل النظام
بنفس ترتيب `docs/trial-run.md`: سعر الصرف، حساب بنكك (الضبط ← المتجر)، المستخدمون (أخواتك)، الأقسام والمنتجات، التغليف وأسعاره، البانرات.

---

## ب. التحديث (كل مرة)

1. أنا أفتح طلب الدمج، CI ينجح، وأنت تقول «ادمج».
2. **إن كان في التحديث تغيير لقاعدة البيانات** (أذكره لك صراحة): Coolify ← `ghusn-db` ← Backups ← **Backup Now** قبل الدمج.
3. بعد الدمج: التطبيق ← **Redeploy** (أو ينشر Coolify وحده إن كان Auto Deploy مفعّلاً). الترحيلات تُطبَّق وحدها عند تشغيل النسخة الجديدة، والنسخة القديمة تبقى تخدم حتى تصبح الجديدة سليمة.
4. تحقق: الحالة **healthy**، و`/api/health`، وافتح الصفحة التي تغيّرت.

**على الماك** يبقى التحديث كما هو (`git pull` ثم `pnpm install` و`pnpm db:migrate` عند الحاجة).

### التراجع
- Coolify ← التطبيق ← **Rollback** (أو **Deployments**) ← اختر نشراً سابقاً ← **Rollback** (يعود الكود فوراً).
- إن فشل البناء نفسه فلا حاجة للتراجع: النسخة القديمة تبقى تعمل. أرسل آخر أسطر **Deployment Logs**.
- الترحيلات لا تُلغى تلقائياً. إن كان الخلل في قاعدة البيانات نفسها: أخبرني قبل أي شيء، والحل الأخير استعادة نسخة **Backup Now** من الخطوة 2.

---

## ج. النسخ الاحتياطي خارج الخادم (قبل الإطلاق الفعلي)
1. أنشئ حساباً على Backblaze B2 ← Bucket خاص `ghusn-backups` ← Application Key بصلاحية هذا الـ Bucket فقط.
2. Coolify ← **S3 Storages** ← **+ Add**: Endpoint الخاص بالـ Bucket (مثل `https://s3.us-west-004.backblazeb2.com`)، المفتاح والسر، الاسم.
3. `ghusn-db` ← Backups ← اختر هذا التخزين للجدول اليومي، واحتفظ بآخر 30 نسخة.
4. **الصور** (`ghusn-uploads`) غير مشمولة — تنتقل إلى Cloudflare R2 في خطوة لاحقة (D-32).

## د. خيارات أثناء التجربة
- **قفل الموقع عن العامة:** Cloudflare ← Zero Trust ← Access ← Application لـ `ghusn.store` ← سياسة: بريدك وبريد أخواتك فقط (رمز يصل بالبريد). يُزال القفل عند الافتتاح.
- **إغلاق المنفذ 8000:** تم — انظر «تأمين لوحة Coolify (D-190)».

## و. قياس الزيارات — Umami (D-108)
الكود جاهز؛ يكفي تثبيت Umami وضبط متغيرين.
1. Cloudflare ← DNS ← `CNAME` باسم `stats` إلى `ghusn.store` (Proxied).
2. Coolify ← المشروع ← production ← **+ New** ← **Services** ← ابحث **Umami** (يأتي مع قاعدة بياناته) ← في خدمة Umami ضع النطاق `https://stats.ghusn.store` ← **Deploy**.
3. افتح `https://stats.ghusn.store` ← الدخول الافتراضي `admin` / `umami` ← **غيّر كلمة السر فوراً** (Settings ← Profile).
4. Settings ← Websites ← **Add website** (الاسم `غصن`، النطاق `ghusn.store`) ← Edit ← Tracking code ← انسخ `data-website-id`.
5. التطبيق ← Environment Variables:
```
UMAMI_SCRIPT_URL=https://stats.ghusn.store/script.js
UMAMI_WEBSITE_ID=القيمة-المنسوخة
```
   ← Save ← Redeploy.
6. افتح المتجر من جوالك ← يجب أن يظهر زائر في **Realtime** خلال ثوانٍ. لوحة الإدارة ونقطة البيع لا تُقاس (مقصود).

## هـ. مشاكل شائعة

| العرض | السبب والحل |
|---|---|
| البناء فشل في `pnpm install` | انقطاع شبكة مؤقت ← **Redeploy** |
| الحالة unhealthy و`/api/health` = 503 | `DATABASE_URL` خطأ أو القاعدة متوقفة ← تحقق من الرابط الداخلي وأن `ghusn-db` يعمل |
| خطأ في السجل عن `BETTER_AUTH_SECRET` | المتغير غير مضبوط ← الخطوة 7 |
| الصور اختفت بعد التحديث | المجلد الدائم غير مضاف ← الخطوة 8 |
| «Too many redirects» | Cloudflare على Flexible ← اجعله **Full (strict)** |
| خطأ Cloudflare **526** | الخادم بلا شهادة صالحة (TRAEFIK DEFAULT CERT) ← الخطوة 10 (3) |
| Coolify اختار Docker Compose والنشر فشل | Build Pack ← **Dockerfile** (الخطوة 6) |
| «Not secure» على جهاز واحد فقط والشهادة من برنامج حماية (مثل ReasonLabs/RAV) | برنامج الحماية يعترض HTTPS على ذلك الجهاز — ليس خللاً في الموقع. جرّب من الجوال على بيانات الهاتف |
| الدخول يرجع لصفحة الدخول | `APP_URL`/`BETTER_AUTH_URL` لا يطابقان الرابط الذي تفتحه (مع/بدون www) |

## Cloudflare Turnstile (D-186)
1. Cloudflare ← **Turnstile** ← **Add widget**: الاسم `Ghusn checkout`، النطاق `ghusn.store`، الوضع **Managed**.
2. في Coolify ← تطبيق غصن ← Environment Variables: `TURNSTILE_SITE_KEY` (العام) و`TURNSTILE_SECRET_KEY` (السري) ← Save ← Restart.
3. التحقق: صفحة إتمام الطلب تُظهر مربع Cloudflare، والطلب يُنشأ بعد اكتماله. بلا المفتاحين يعمل المتجر بلا تحقق.

## تأمين لوحة Coolify (D-190)
الوضع الحالي (منذ 2026-12-05): اللوحة على **`https://coolify.ghusn.store`** فقط، والدخول بالـ IP مغلق.

1. **Cloudflare ← DNS:** سجل `CNAME` باسم `coolify` يشير إلى `ghusn.store`، **Proxied** (مثل `www` و`stats`).
2. **Coolify ← Settings ← General ← URL:** `https://coolify.ghusn.store` (يُحفظ بـ Enter). يصدر Coolify الشهادة وحده خلال دقيقة.
3. **التحقق بخطوتين:** Coolify ← اسمك أسفل القائمة ← Profile ← Two-factor Authentication. رموز الاسترداد محفوظة خارج الجهاز — بلا الجوال ولا الرموز لا دخول.
4. **جدار Hostinger** (hPanel ← VPS ← Security ← **Firewall**)، مجموعة `Ghusn` مفعّلة على الخادم:

   | Action | Protocol | Port | Source |
   |---|---|---|---|
   | Accept | SSH | 22 | Any |
   | Accept | HTTPS | 443 | Custom: كل نطاق من نطاقات Cloudflare (15 قاعدة) |
   | Accept | HTTP | 80 | Custom: كل نطاق من نطاقات Cloudflare (15 قاعدة) |
   | Drop | Any | Any | Any (افتراضية) |

   **80 و443 لعناوين Cloudflare فقط (D-199)** — 32 قاعدة. لا يصل أحد للخادم إلا عبر Cloudflare، فلا يُتجاوز وعنوان الزائر (`cf-connecting-ip`) لا يُزوَّر. النطاقات (IPv4؛ لا سجل AAAA فلا حاجة لـ IPv6) — طابقها سنوياً مع `https://www.cloudflare.com/ips-v4`:
   `173.245.48.0/20` `103.21.244.0/22` `103.22.200.0/22` `103.31.4.0/22` `141.101.64.0/18` `108.162.192.0/18` `190.93.240.0/20` `188.114.96.0/20` `197.234.240.0/22` `198.41.128.0/17` `162.158.0.0/15` `104.16.0.0/13` `104.24.0.0/14` `172.64.0.0/13` `131.0.72.0/22`

   كل سجل DNS يشير للخادم يجب أن يكون **Proxied** (برتقالي) — الرمادي لن يعمل. التحقق: `http://<IP الخادم>` لا يرد (ينتهي الوقت). **التراجع:** أعد `Accept HTTP 80 Any` و`Accept HTTPS 443 Any` ← Apply changes.

   كل ما عداها مغلق: `8000` (اللوحة بالـ IP) و`6001`/`6002` (Coolify يمرّر الطرفية والتحديث اللحظي عبر HTTPS) و`5432`. استخدم جدار Hostinger لا `ufw`: Docker يتجاوز `ufw`. بعد أي تعديل على القواعد اضغط **Apply changes**.
5. **قاعدة البيانات:** `ghusn-db` ← Access = **Private** (لا منفذ عام).
6. **التنظيف التلقائي:** Servers ← localhost ← **Docker Cleanup**: يومياً `0 0 * * *` UTC؛ Unused volumes = **Keep**، Application images = **Keep retained images** (يحفظ نسخ التراجع). **Advanced ← Disk usage:** تنبيه عند 80% (يصل فقط بعد ضبط Notifications).

**ممنوع على الخادم:** `docker volume prune` و`docker system prune --volumes` — قد يحذفان قاعدة البيانات والصور. للفحص فقط: `df -h /` و`docker system df`.

**إن أغلقت على نفسك:** hPanel ← Firewall ← أطفئ المجموعة ← **Apply changes** (يعود كل شيء فوراً)، أو استخدم **Web console** من hPanel.

## نطاق الإدارة — admin.ghusn.store (D-197)
الإدارة ونقطة البيع على نطاقها الخاص، و`ghusn.store/admin` و`/pos` و`/login` تصبح 404 (بلا تحويل). المفتاح متغير واحد: `ADMIN_HOST`.

**قبل البدء:** تأكد أن نقطة البيع لا تحمل فواتير دون اتصال لم تُرسل (شارة «بانتظار الإرسال» = 0) على كل جهاز.

1. **Cloudflare** ← DNS ← Add record: Type `CNAME`، Name `admin`، Target `ghusn.store`، Proxy **Proxied** (برتقالي) ← Save.
2. **Coolify** ← التطبيق ← **Domains** ← **+ Add Domain**: Protocol `https`، Domain `admin.ghusn.store`، Port `3000`، Path فارغ ← Save. ثم `⋯` على سطره ← Search engine indexing = **Noindex** ← Save. ← **Redeploy**. افتح `https://admin.ghusn.store/admin` — يجب أن تفتح (والقديم ما زال يعمل).
   - Coolify يضيف تلقائياً `www.admin.ghusn.store` لأن «www redirect» إعداد عام للتطبيق (يبقى **Redirect to non-www** من أجل `www.ghusn.store`). اتركه: بلا سجل DNS لا يصل إليه أحد، ويظهر «DNS mismatch» — **لا تُنشئ له سجلاً في Cloudflare**.
3. **Environment Variables** ← أضف `ADMIN_HOST=admin.ghusn.store` وغيّر `BETTER_AUTH_URL` إلى `https://admin.ghusn.store` ← Save ← **Redeploy**.
4. **تحقّق:** `https://admin.ghusn.store` ← صفحة الدخول ← الدخول يعمل. `https://ghusn.store/admin` ← «الصفحة غير موجودة». `https://ghusn.store` ← المتجر كما هو.
5. **الأجهزة:** كل الجلسات تبقى لكن على النطاق القديم؛ سجّل الدخول من جديد على `admin.ghusn.store`. احذف تطبيق نقطة البيع المثبّت من الشاشة الرئيسية وثبّته من `https://admin.ghusn.store/pos`، ثم فعّل الإشعارات من جديد (الإشعارات مربوطة بالنطاق).

**التراجع:** احذف `ADMIN_HOST` وأعد `BETTER_AUTH_URL` إلى `https://ghusn.store` ← Redeploy — يعود كل شيء كما كان.

## التحقق بخطوتين — الاسترداد (D-198)
- **مستخدمة ضاع جوالها ورموزها:** المالك ← المستخدمون ← «إلغاء التحقق بخطوتين» تحت اسمها (تُنهى جلساتها) ← تدخل بكلمة السر وتفعّله من «الأمان».
- **المالك ضاع جواله ورموزه:** Coolify ← التطبيق ← **Terminal** ← `pnpm owner:setup` ← الاسم والرقم وكلمة سر جديدة. يُوقف التحقق بخطوتين وينهي الجلسات؛ فعّله من جديد من «الأمان».
- رموز الاسترداد تُحفظ خارج الجوال (ورقة مطبوعة أو مدير كلمات سر).
