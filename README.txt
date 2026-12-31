=== طريقة رفع الموقع على Cloudflare Workers مجاناً ===
1. ادخل Cloudflare > Storage & Databases > KV > Create namespace (سميه BOT_KV)
2. انسخ الـ ID حق الـ KV وحطه داخل wrangler.toml مكان PUT_YOUR_KV_ID_HERE
3. من Cloudflare > Workers & Pages > Create Worker
4. انسخ محتوى worker.js وحطه داخل محرر الكود في الموقع
5. من Settings > Bindings > Add KV Namespace: Variable name = BOT_KV واختر الـ Namespace
6. من Settings > Variables and Secrets أضف التالي:
   - ADMIN_PASSWORD = باسوورد الأدمن الخاص فيك
   - GEMINI_KEYS = مفاتيح جيمناي مفصولة بفاصلة ,
   - GROQ_KEYS = مفاتيح قروك مفصولة بفاصلة ,
7. ادخل رابط الموقع: رابطك/admin لإضافة المستخدمين ومراقبة الشاتات!
