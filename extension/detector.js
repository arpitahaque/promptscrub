/*
 * PromptScrub detection engine.
 *
 * Finds personal and secret data in text and replaces it with consistent,
 * reversible placeholders such as [EMAIL_1] or [NAME_2]. Runs entirely in
 * the browser (or Node.js for tests). Nothing is sent anywhere.
 *
 * Works as a classic script (sets globalThis.PromptScrub) and as a
 * CommonJS module (module.exports), so the extension and the test suite
 * share exactly the same code.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PromptScrub = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ------------------------------------------------------------------ data --

  // Common first names (US Census / SSA lists plus common South Asian,
  // Hispanic and East Asian names). Used only together with a following
  // capitalized surname, never on their own, to keep false alarms low.
  const FIRST_NAMES = new Set((
    "james john robert michael william david richard joseph thomas charles christopher daniel matthew " +
    "anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason " +
    "jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel " +
    "gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry douglas " +
    "zachary peter kyle ethan walter noah jeremy christian keith roger terry gerald harold sean austin carl " +
    "arthur lawrence dylan jesse jordan bryan billy joe bruce gabriel logan albert willie alan juan wayne " +
    "elijah randy roy vincent ralph eugene russell bobby mason philip louis liam lucas oliver aiden carlos " +
    "luis miguel diego mateo javier alejandro ricardo fernando jorge pedro manuel " +
    "mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret " +
    "sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca " +
    "sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine " +
    "christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia joyce virginia " +
    "victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria " +
    "teresa ann sara madison frances kathryn janice jean abigail alice judy sophia isabella denise amber " +
    "doris marilyn danielle beverly charlotte natalie theresa diana brittany kayla alexis lori ava mia " +
    "chloe ella zoe lily sofia camila valeria lucia elena gabriela daniela carmen rosa ana " +
    "mohammed muhammad ahmed ali hassan hussein omar fatima aisha ayesha zainab mariam " +
    "arpita ashik rahul priya anil sunil amit sanjay vijay raj ravi arjun rohan neha pooja anjali deepa " +
    "sneha kavya divya nusrat farhana tasnim rafiq karim rahim jamal nasir imran " +
    "wei li ming hui jun yan chen hiroshi yuki kenji sakura min seo jin hyun " +
    "andrew dana dana chris alex sam taylor morgan casey jamie riley"
  ).split(/\s+/));

  // Capitalized words that follow cue words but are not names.
  const NOT_NAMES = new Set((
    "the a an and or but if this that these those it its i you he she we they my your our their " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june july " +
    "august september october november december today tomorrow yesterday everyone all team there here " +
    "please thanks thank hello hi dear sir madam regards best sincerely cheers support customer service " +
    "admin user manager doctor nurse patient client student employee staff hr it ai chatgpt claude gemini " +
    "copilot python java javascript sql excel word google microsoft apple amazon openai anthropic " +
    "new old good great happy sorry sure okay ok yes no not also just very really still world there " +
    "hiring committee members admissions folks guys friends again soon later"
  ).split(/\s+/));

  const SURNAME_STOP = new Set((
    "street avenue road drive lane boulevard court university college school hospital clinic center " +
    "centre inc llc ltd corp company group bank department office county city state park health care " +
    "medical services system systems"
  ).split(/\s+/));

  const LABELS = {
    PRIVATE_KEY: "Private key",
    API_KEY: "API key or token",
    PASSWORD: "Password",
    CONNECTION_STRING: "Database connection string",
    SSN: "Social Security number",
    CREDIT_CARD: "Credit card number",
    IBAN: "Bank account (IBAN or SWIFT)",
    ACCOUNT_ID: "Account, record or case number",
    GOVERNMENT_ID: "Government ID",
    CRYPTO_WALLET: "Crypto wallet address",
    SECRET_URL: "Link with a password or token",
    EMAIL: "Email address",
    PHONE: "Phone number",
    DATE_OF_BIRTH: "Date of birth",
    ADDRESS: "Street address",
    IP_ADDRESS: "IP or device address",
    PROFILE_URL: "Social profile link",
    NAME: "Person's name",
    CUSTOM: "Your custom word",
  };

  // Higher number wins when two findings overlap.
  const PRIORITY = {
    PRIVATE_KEY: 100, CONNECTION_STRING: 95, SECRET_URL: 92, API_KEY: 90, PASSWORD: 85, CREDIT_CARD: 80,
    SSN: 78, GOVERNMENT_ID: 77, IBAN: 76, CRYPTO_WALLET: 74, EMAIL: 70, ACCOUNT_ID: 65, DATE_OF_BIRTH: 60, PHONE: 55,
    IP_ADDRESS: 50, PROFILE_URL: 48, ADDRESS: 45, NAME: 40, CUSTOM: 30, // custom words lose to any longer overlapping finding
  };

  // Secrets are always dangerous to paste into an AI tool.
  const SECRET_TYPES = new Set(["PRIVATE_KEY", "API_KEY", "PASSWORD", "CONNECTION_STRING", "SECRET_URL"]);

  // How the settings screen groups the types.
  const GROUPS = [
    ["Secrets", ["API_KEY", "PASSWORD", "PRIVATE_KEY", "CONNECTION_STRING", "SECRET_URL"]],
    ["Identity", ["NAME", "SSN", "GOVERNMENT_ID", "DATE_OF_BIRTH"]],
    ["Financial", ["CREDIT_CARD", "IBAN", "CRYPTO_WALLET", "ACCOUNT_ID"]],
    ["Contact & location", ["EMAIL", "PHONE", "ADDRESS", "PROFILE_URL", "IP_ADDRESS"]],
  ];

  // -------------------------------------------------------------- helpers --

  // ORCID iD check character (ISO 7064 MOD 11-2).
  function orcidValid(s) {
    const d = s.replace(/-/g, "");
    let total = 0;
    for (let i = 0; i < 15; i++) total = (total + (d.charCodeAt(i) - 48)) * 2;
    const r = (12 - (total % 11)) % 11;
    return d[15] === (r === 10 ? "X" : String(r));
  }

  // Paths on these sites that are not someone's profile.
  const NOT_PROFILE = /^(?:about|features|pricing|login|logout|signup|join|explore|topics|settings|marketplace|home|search|i|share|intent|hashtag|help|terms|privacy|policies|legal|blog|jobs|careers|notifications|messages|watch|explore|reel|reels|stories|p|tv|events|groups|pages|marketplace|sponsors|enterprise|team|customer-stories|security|readme|collections|trending|apps|orgs|new|login|sessions|contact|status|docs|site|developers|business)$/i;

  function luhn(digits) {
    let sum = 0, alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = digits.charCodeAt(i) - 48;
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n; alt = !alt;
    }
    return sum % 10 === 0;
  }

  function ibanValid(raw) {
    const s = raw.replace(/\s+/g, "").toUpperCase();
    if (s.length < 15 || s.length > 34) return false;
    const moved = s.slice(4) + s.slice(0, 4);
    let rem = 0;
    for (const ch of moved) {
      const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
      for (const d of v) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
    }
    return rem === 1;
  }

  // Verhoeff checksum (India Aadhaar numbers).
  const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
    [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
  const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
    [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
  function verhoeff(num) {
    let c = 0;
    const d = num.replace(/\D/g, "").split("").reverse();
    for (let i = 0; i < d.length; i++) c = VD[c][VP[i % 8][+d[i]]];
    return c === 0;
  }

  // Vehicle identification number check digit (North America).
  function vinValid(v) {
    const map = { A:1,B:2,C:3,D:4,E:5,F:6,G:7,H:8,J:1,K:2,L:3,M:4,N:5,P:7,R:9,S:2,T:3,U:4,V:5,W:6,X:7,Y:8,Z:9 };
    const w = [8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2];
    if (!/\d/.test(v) || !/[A-Z]/.test(v)) return false;
    let sum = 0;
    for (let i = 0; i < 17; i++) sum += (/\d/.test(v[i]) ? +v[i] : map[v[i]]) * w[i];
    const r = sum % 11;
    return v[8] === (r === 10 ? "X" : String(r));
  }

  function mixedToken(s) { return /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s); }

  function ipv4Valid(s) {
    const p = s.split(".");
    return p.length === 4 && p.every((x) => x.length <= 3 && +x <= 255 && !(x.length > 1 && x[0] === "0"));
  }

  const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  const DATE = `(?:\\d{1,2}[\\/.-]\\d{1,2}[\\/.-](?:\\d{4}|\\d{2})|\\d{4}-\\d{2}-\\d{2}|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{4})`;
  const STREET = "(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|way|place|pl|terrace|ter|circle|cir|parkway|pkwy|highway|hwy)";

  // ------------------------------------------------------------- detectors --
  // Each rule: [type, regex, options]. `group` picks the capture group to
  // redact (default whole match); `check` validates the matched text.

  const RULES = [
    ["PRIVATE_KEY", /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]+?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g],
    ["PRIVATE_KEY", /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]+?-----END PGP PRIVATE KEY BLOCK-----/g],
    ["SECRET_URL", /\bhttps?:\/\/[^\s:@\/]+:[^\s@\/]+@[^\s'"`<>]+/gi, { trim: /[.,;:)\]]+$/ }],
    ["SECRET_URL", /\bhttps?:\/\/[^\s'"`<>]+[?&#](?:access_token|refresh_token|id_token|token|api_?key|apikey|key|secret|password|pwd|sig|signature|X-Amz-Signature|X-Goog-Signature|sv=[^&\s]*&sig)=[^\s'"`<>]{8,}/gi, { trim: /[.,;:)\]]+$/ }],
    ["CONNECTION_STRING", /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql|sqlserver):\/\/[^\s:@\/]+:[^\s@\/]+@[^\s'"`<>]+/gi, { trim: /[.,;:)\]]+$/ }],
    ["API_KEY", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
    ["API_KEY", /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/g],
    ["API_KEY", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g],
    ["API_KEY", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
    ["API_KEY", /\bAIza[0-9A-Za-z_-]{35}\b/g],
    ["API_KEY", /\b(?:sk|rk|pk)_(?:live|test)_[0-9a-zA-Z]{16,}\b/g],
    ["API_KEY", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
    ["API_KEY", /\b(?:glpat|glptt|gldt)-[A-Za-z0-9_-]{20,}/g],                      // GitLab
    ["API_KEY", /\bnpm_[A-Za-z0-9]{36}\b/g],                                        // npm
    ["API_KEY", /\bpypi-AgE[A-Za-z0-9_-]{50,}/g],                                    // PyPI
    ["API_KEY", /\bhf_[A-Za-z0-9]{30,}\b/g],                                         // Hugging Face
    ["API_KEY", /\bSG\.[A-Za-z0-9_-]{20,24}\.[A-Za-z0-9_-]{39,50}\b/g],               // SendGrid
    ["API_KEY", /\bdop_v1_[a-f0-9]{64}\b/g],                                         // DigitalOcean
    ["API_KEY", /\bya29\.[0-9A-Za-z_-]{20,}/g],                                       // Google OAuth
    ["API_KEY", /\b(?:AC|SK)[a-f0-9]{32}\b/g],                                        // Twilio
    ["API_KEY", /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g],                            // Shopify
    ["API_KEY", /\bkey-[0-9a-f]{32}\b/g],                                              // Mailgun
    ["API_KEY", /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g],                                  // Telegram bot
    ["API_KEY", /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}\b/g],                    // Discord bot
    ["API_KEY", /\b(?:sq0atp|sq0csp|EAAA)[A-Za-z0-9_-]{22,}/g],                          // Square
    ["API_KEY", /\bwhsec_[A-Za-z0-9+\/=]{24,}/g],                                         // Stripe webhook secret
    ["API_KEY", /\bxapp-\d-[A-Z0-9]+-\d+-[a-f0-9]{32,}\b/g],                              // Slack app token
    ["API_KEY", /\blin_(?:api|oauth)_[A-Za-z0-9]{32,}\b/g],                                 // Linear
    ["API_KEY", /\b(?:ntn_[A-Za-z0-9]{40,}|secret_[A-Za-z0-9]{43})\b/g],                      // Notion
    ["API_KEY", /\bgsk_[A-Za-z0-9]{40,}\b/g],                                               // Groq
    ["API_KEY", /\br8_[A-Za-z0-9]{30,}\b/g],                                                // Replicate
    ["API_KEY", /\bpplx-[A-Za-z0-9]{40,}\b/g],                                              // Perplexity
    ["API_KEY", /\bATATT[A-Za-z0-9_=-]{40,}/g],                                              // Atlassian
    ["API_KEY", /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/g],                                     // Postman
    ["API_KEY", /\bsbp_[a-f0-9]{40}\b/g],                                                   // Supabase
    ["API_KEY", /\bdapi[a-f0-9]{32}(?:-\d)?\b/g],                                           // Databricks
    ["API_KEY", /\bdp\.(?:pt|st|sa|ct)\.[A-Za-z0-9]{40,}\b/g],                              // Doppler
    ["API_KEY", /\b(?:sk|pk)\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g],                  // Mapbox
    ["API_KEY", /\bglc_[A-Za-z0-9+\/=]{32,}/g],                                             // Grafana
    ["API_KEY", /\bAKC[a-zA-Z0-9]{10,}\b/g, { check: (s) => s.length >= 70 }],             // JFrog
    ["SECRET_URL", /\bhttps:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9\/_-]{20,}/g], // Slack webhook
    ["SECRET_URL", /\bhttps:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{30,}/g], // Discord webhook
    ["SECRET_URL", /\bhttps:\/\/[a-z0-9-]+\.webhook\.office\.com\/[^\s'"`<>]{30,}/gi],              // Teams webhook
    ["API_KEY", /\bAccountKey=([A-Za-z0-9+\/=]{40,})/g, { group: 1 }],                  // Azure storage
    ["API_KEY", /\b(?:SharedAccessSignature|sig)=([A-Za-z0-9%+\/=]{30,})/g, { group: 1 }],
    ["API_KEY", /\baws.{0,20}secret.{0,20}?[:=]\s*["']?([A-Za-z0-9\/+=]{40})\b/gi, { group: 1 }],
    ["API_KEY", /\bAuthorization\s*:\s*(?:Bearer|Basic|Token|Bot)\s+([A-Za-z0-9._~+\/=-]{16,})/gi, { group: 1 }],
    ["API_KEY", /^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:SECRET|TOKEN|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CLIENT_KEY|AUTH_KEY|WEBHOOK)[A-Z0-9_]*[ \t]*[=:][ \t]*["']?([^\s"'#]{8,})/gm, { group: 1 }],
    ["PASSWORD", /^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:PASSWORD|PASSWD|PWD|PASS)[A-Z0-9_]*[ \t]*[=:][ \t]*["']?([^\s"'#]{4,})/gm, { group: 1 }],
    ["API_KEY", /\b(?:api[_-]?key|apikey|secret(?:[_-]?key)?|access[_-]?token|auth[_-]?token|client[_-]?secret|bearer)\b["']?\s*[:=]?\s*["']?([A-Za-z0-9_\-\/+=.]{16,})/gi, { group: 1, check: (s) => /\d/.test(s) && /[A-Za-z]/.test(s) }],
    ["PASSWORD", /["']?(?:password|passwd|pwd|secret)["']?\s*:\s*["']([^"'\s]{4,})["']/gi, { group: 1 }],
    ["PASSWORD", /\b(?:password|passwd|pwd|passcode|passphrase)\b(?:\s*[:=]\s*|\s+(?:is|was)\s+(?:set to\s+)?|\s+-\s+)["'`]?([^\s"'`]{4,})/gi, { group: 1, trim: /[.,;:)\]]+$/ }],
    ["CREDIT_CARD", /\b(?:\d[ -]?){12,18}\d\b/g, { check: (s) => { const d = s.replace(/\D/g, ""); return d.length >= 13 && d.length <= 19 && /^[3-6]/.test(d) && luhn(d); } }],
    ["SSN", /\b(?!000|666|9\d\d)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}\b/g],
    ["SSN", /\b(?:ssn|social security(?: number| no\.?| #)?|ss#|ssn#)\s*(?:is|:|#|-)?\s*(\d{3}([- ]?)\d{2}\2\d{4})\b/gi, { group: 1 }],
    ["SSN", /\b(?:ssn|social security(?: number| no\.?| #)?)\s*(?:is|:|#|-)?\s*((?:\*|x|X|•|\d){3}-(?:\*|x|X|•|\d){2}-\d{4})\b/gi, { group: 1, check: (s) => /\d{4}$/.test(s) }],
    ["IBAN", /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, { check: ibanValid }],
    ["GOVERNMENT_ID", /\b(?:passport|driver'?s?\s+licen[cs]e|DL|national\s+id(?:entity)?(?:\s+card)?|NID|NIC|aadhaa?r|PAN(?:\s+card)?|SIN|NINO|national\s+insurance|EIN|ITIN|TIN|tax\s*id|tax\s+identification|medicare|MBI|voter\s+id|green\s+card|alien|A-number|visa\s+(?:number|no\.?|#))(?:\s+(?:number|no\.?|#|id))?\s*(?:is|:|#|-)?\s*([A-Z0-9][A-Z0-9 -]{4,18}[A-Z0-9])\b/gi, { group: 1, check: (s) => /\d/.test(s.split(/\s/)[0]) && s.replace(/\D/g, "").length >= 4 }],
    ["GOVERNMENT_ID", /\b[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g],              // UK National Insurance
    ["GOVERNMENT_ID", /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g],                                        // India PAN
    ["GOVERNMENT_ID", /\b[2-9]\d{3} ?\d{4} ?\d{4}\b/g, { check: (s) => s.replace(/\D/g, "").length === 12 && verhoeff(s) }], // Aadhaar
    ["GOVERNMENT_ID", /\b\d{3}[ -]\d{3}[ -]\d{3}\b/g, { check: (s) => luhn(s.replace(/\D/g, "")) && !/^0/.test(s) }], // Canada SIN
    ["GOVERNMENT_ID", /\b[1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d-?[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d-?[AC-HJKMNP-RT-Y]{2}\d{2}\b/g], // Medicare MBI
    ["CRYPTO_WALLET", /\bbc1[ac-hj-np-z02-9]{25,59}\b/g],
    ["CRYPTO_WALLET", /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/g, { check: mixedToken }],
    ["CRYPTO_WALLET", /\b0x[a-fA-F0-9]{40}\b/g],
    ["ACCOUNT_ID", /\b[A-HJ-NPR-Z0-9]{17}\b/g, { check: vinValid }],
    ["IP_ADDRESS", /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g],
    ["PROFILE_URL", /\b(?:https?:\/\/)?(?:www\.|[a-z]{2}\.)?(?:linkedin\.com\/(?:in|pub)|github\.com|gitlab\.com|x\.com|twitter\.com|facebook\.com|fb\.com|instagram\.com|threads\.net|tiktok\.com|medium\.com|bsky\.app\/profile|youtube\.com|reddit\.com\/(?:u|user))\/@?([A-Za-z0-9][A-Za-z0-9_.-]{1,99})(?:\/[A-Za-z0-9_.-]+)*\/?/gi,
      { check: (s) => { const m = s.match(/\.(?:com|net|app)\/(?:(?:in|pub|profile|u|user)\/)?@?([^/?#]+)/i); return !!m && !NOT_PROFILE.test(m[1]); } }],
    ["ACCOUNT_ID", /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g, { check: orcidValid }],                // ORCID iD
    ["EMAIL", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g],
    ["ACCOUNT_ID", /\b(?:mrn|medical record(?: number| no\.?| #)?|patient id|member id|policy(?: number| no\.?| #)|account(?: number| no\.?| #)|acct(?: no\.?| #)?|routing(?: number| no\.?)?|employee id|student id|case (?:number|no\.?|#)|claim (?:number|no\.?|#)|routing|swift|bic|sort code|license plate|plate(?: number)?|vin|serial(?: number| no\.?)?)\s*(?:is|:|#|-)?\s*([A-Z0-9][A-Z0-9-]{4,})\b/gi, { group: 1, check: (s) => /\d/.test(s) }],
    ["IBAN", /\b(?:swift|bic)(?:\s*(?:code|no\.?|#|number))?\s*(?:is|:|#|-)?\s*([A-Za-z]{6}[A-Za-z0-9]{2}(?:[A-Za-z0-9]{3})?)\b/gi, { group: 1, check: (s) => s === s.toUpperCase() && /^[A-Z]{6}/.test(s) }],
    ["ACCOUNT_ID", /\b(?:docket|case|cause|matter|file)(?:\s*(?:number|no\.?|#|num))\s*(?:is|:|#|-)?\s*([A-Z0-9][A-Z0-9:.\/-]{3,})\b/gi, { group: 1, check: (s) => /\d/.test(s) }],
    ["ACCOUNT_ID", /\b\d{1,2}:\d{2}-(?:cv|cr|mj|mc|bk|ap|md)-\d{3,6}(?:-[A-Z]{2,4})*\b/gi],    // US federal court docket
    ["ACCOUNT_ID", /\b(?:npi|dea(?: number| no\.?| #)?|insurance id|subscriber id|group(?: number| no\.?| #)|health plan(?: id| number)|beneficiary id|encounter id|accession(?: number| no\.?| #)?|loan(?: number| no\.?| #)|invoice(?: number| no\.?| #)|tracking(?: number| no\.?| #)|ticket(?: number| no\.?| #)|badge(?: number| no\.?| #|id)|patient(?: number| no\.?| #))\s*(?:is|:|#|-)?\s*([A-Z0-9][A-Z0-9-]{4,})\b/gi, { group: 1, check: (s) => /\d/.test(s) }],
    ["DATE_OF_BIRTH", new RegExp(`\\b(?:dob|d\\.o\\.b\\.?|date of birth|birth ?date|born(?: on)?|birthday(?: is)?)\\s*[:\\-]?\\s*(${DATE})`, "gi"), { group: 1 }],
    ["PHONE", /(?:\+1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g],
    ["PHONE", /\+(?!1[\s.-]?\d{3}[\s.-]\d{3}[\s.-]\d{4})\d{1,3}(?:[\s.-]?\d{2,5}){2,4}\b/g, { check: (s) => { const n = s.replace(/\D/g, "").length; return n >= 9 && n <= 15; } }],
    ["PHONE", /\b(?:phone|tel|cell|mobile|call(?: me)?(?: at)?|text(?: me)?(?: at)?)\s*[:#]?\s*(\d{10})\b/gi, { group: 1 }],
    ["PHONE", /\+\d{1,3}[\s.-]?\d{3}[\s.-]\d{4}\b/g],
    ["PHONE", /\b(?:phone|tel|telephone|cell|mobile|fax|whatsapp|contact(?: number| no\.?)?|ph)\s*(?:number|no\.?|#)?\s*[:#-]?\s*(\+?\(?\d[\d\s().-]{5,17}\d)/gi, { group: 1, check: (s) => { const n = s.replace(/\D/g, "").length; return n >= 7 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(s); } }],
    ["IP_ADDRESS", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, { check: ipv4Valid }],
    ["IP_ADDRESS", /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}:?){1,6}\b/gi, { check: (s) => (s.match(/:/g) || []).length >= 3 }],
    ["ADDRESS", new RegExp(`\\b\\d{1,6}\\s+(?:[NSEW]\\.?\\s+)?(?:[A-Z0-9][A-Za-z0-9'.-]*\\s+){1,4}${STREET}\\b\\.?(?:\\s+(?:[NS][EW]|[NSEW])\\b\\.?(?!\\w))?(?:,?\\s+(?:apt|apartment|suite|ste|unit|#)\\.?\\s*[A-Za-z0-9-]+)?`, "gi"),
      { check: (s) => /[A-Za-z]/.test(s.replace(/^\d+/, "")) }],
    ["ADDRESS", /\b(?:(?:St|Ste|Ft|Mt|Saint|Fort|Mount)\.?\s)?[A-Z][a-z]+(?:\s[A-Z][a-z]+){0,2},\s(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\s\d{5}(?:-\d{4})?\b/g],
  ];

  const CAP = "[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?(?![A-Za-z])";
  const NAME_RULES = [
    // Title + name: Dr. Priya Shah, Mrs Lopez
    new RegExp(`\\b(?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof|Professor|Rev|Sgt|Capt|Judge|Nurse)\\.?\\s+(${CAP}(?:[ \\t]+${CAP}){0,2})`, "g"),
    // Cue phrase + name: "my name is Ana Ruiz", "patient John Smith", "Dear Kevin,"
    new RegExp(`\\b(?:[Mm]y name is|[Mm]y name's|[Nn]ame\\s*:|[Pp]atient(?: name)?\\s*:?|[Cc]lient|[Ee]mployee|[Ss]tudent|[Cc]ustomer|[Cc]oworker|[Cc]olleague|[Mm]anager|[Bb]oss|[Hh]usband|[Ww]ife|[Pp]artner|[Ss]on|[Dd]aughter|[Mm]other|[Ff]ather|[Bb]rother|[Ss]ister|[Ff]riend|[Nn]amed|[Cc]alled|[Dd]ear|[Hh]i|[Hh]ello|[Hh]ey|[Ff]rom:|[Tt]o:|[Cc]c:|[Aa]ttn:?|[Ss]igned)\\s+(${CAP}(?:[ \\t]+${CAP}){0,2})`, "g"),
    // "I'm Priya", "this is Omar" (accepted only for known first names)
    new RegExp(`\\b(?:I'm|I am|[Tt]his is|[Ii]t's|[Mm]e,)[ \\t]+(${CAP}(?:[ \\t]+${CAP}){0,2})`, "g"),
    // Sign-off on its own line: "Thanks,\nMaria Gomez"
    new RegExp(`(?:^|\\n)\\s*(?:[Tt]hanks|[Tt]hank you|[Rr]egards|[Bb]est(?: regards)?|[Ss]incerely|[Cc]heers|[Ww]arm regards|[Kk]ind regards|[Rr]espectfully)[,!]?\\s*\\n\\s*(${CAP}(?:[ \\t]+${CAP}){0,2})`, "g"),
    // Known first name + capitalized surname anywhere: "... sent to Kevin Okafor ..."
    new RegExp(`\\b(${CAP}[ \\t]+${CAP}(?:[ \\t]+${CAP})?)\\b`, "g"),
  ];

  // Trim cue words and non-name words from the ends; returns [offset, name]
  // with `name` an exact substring of `raw`, or null.
  function cleanName(raw, needsKnownFirst) {
    const words = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(raw))) words.push({ w: m[0], s: m.index, e: m.index + m[0].length });
    const bad = (w) => NOT_NAMES.has(w.toLowerCase());
    while (words.length && bad(words[0].w)) words.shift();
    while (words.length && (bad(words[words.length - 1].w) || SURNAME_STOP.has(words[words.length - 1].w.toLowerCase()))) words.pop();
    if (!words.length) return null;
    if (needsKnownFirst) {
      if (words.length < 2 || !FIRST_NAMES.has(words[0].w.toLowerCase())) return null;
      if (words.slice(1).some((x) => SURNAME_STOP.has(x.w.toLowerCase()) || bad(x.w))) return null;
    }
    return [words[0].s, raw.slice(words[0].s, words[words.length - 1].e)];
  }

  // --------------------------------------------------------------- engine --

  function findAll(text, options) {
    const enabled = options && options.types ? new Set(options.types) : null;
    const out = [];
    const want = (t) => !enabled || enabled.has(t);

    for (const [type, re, opt = {}] of RULES) {
      if (!want(type)) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        let value = opt.group ? m[opt.group] : m[0];
        if (value == null) continue;
        const start = opt.group ? m.index + m[0].lastIndexOf(value) : m.index;
        if (opt.trim) {
          value = value.replace(opt.trim, "");
        }
        if (opt.check && !opt.check(value)) continue;
        out.push({ type, start, end: start + value.length, value });
        if (m[0].length === 0) re.lastIndex++;
      }
    }

    // The user's own "always hide" words and phrases (case-insensitive,
    // whole words). These always run, whatever types are switched off.
    for (const term of (options && options.terms) || []) {
      const t = String(term).trim();
      if (t.length < 2) continue;
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, "giu");
      let m;
      while ((m = re.exec(text))) out.push({ type: "CUSTOM", start: m.index, end: m.index + m[0].length, value: m[0] });
    }

    if (want("NAME")) {
      NAME_RULES.forEach((re, i) => {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
          const raw = m[1];
          const generic = i === NAME_RULES.length - 1;
          const cleaned = cleanName(raw, generic);
          if (!cleaned) {
            // "Call Priya Patel": the first word is not a name, so try again
            // starting at the next word.
            if (generic) { const sp = raw.search(/[ \t]/); if (sp > 0) re.lastIndex = m.index + sp + 1; }
            continue;
          }
          const [offset, name] = cleaned;
          if (i === 1) {
            // Weak cues ("student", "from:") need a full name or a known first name.
            const cue = m[0].slice(0, m[0].lastIndexOf(raw)).trim().toLowerCase();
            const strong = /^(my name|name|dear|hi|hello|hey|named|called|signed|attn)/.test(cue);
            if (!strong && name.split(/\s+/).length < 2 && !FIRST_NAMES.has(name.toLowerCase())) continue;
          }
          if (i === 2 && !FIRST_NAMES.has(name.split(/\s+/)[0].toLowerCase())) continue;
          const start = m.index + m[0].lastIndexOf(raw) + offset;
          out.push({ type: "NAME", start, end: start + name.length, value: name });
          if (generic) re.lastIndex = m.index + m[0].length;
        }
      });
      // Once a full name is known, also catch later mentions of its parts
      // ("Kevin Okafor ... Okafor said ...").
      const parts = new Set();
      for (const f of out) if (f.type === "NAME") for (const w of f.value.split(/\s+/)) if (w.length >= 3 && !NOT_NAMES.has(w.toLowerCase())) parts.add(w);
      for (const w of parts) {
        const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
        let m;
        while ((m = re.exec(text))) out.push({ type: "NAME", start: m.index, end: m.index + w.length, value: w });
      }
    }
    const found = resolve(out);
    // `skip` lets the caller leave chosen values alone (for example a value
    // the user decided to show).
    return options && options.skip ? found.filter((f) => !options.skip(f)) : found;
  }

  // Keep the best finding where several overlap.
  function resolve(found) {
    found.sort((a, b) => a.start - b.start || (PRIORITY[b.type] - PRIORITY[a.type]) || (b.end - b.start) - (a.end - a.start));
    const kept = [];
    for (const f of found) {
      const clash = kept.findIndex((k) => f.start < k.end && k.start < f.end);
      if (clash === -1) { kept.push(f); continue; }
      const k = kept[clash];
      const better = PRIORITY[f.type] > PRIORITY[k.type] ||
        (PRIORITY[f.type] === PRIORITY[k.type] && f.end - f.start > k.end - k.start);
      if (better) kept[clash] = f;
    }
    // A replacement can now overlap a later kept item; drop those.
    kept.sort((a, b) => a.start - b.start);
    const final = [];
    for (const f of kept) if (!final.length || f.start >= final[final.length - 1].end) final.push(f);
    return final.map((f) => Object.assign({}, f, { label: LABELS[f.type], secret: SECRET_TYPES.has(f.type) }));
  }

  function norm(type, value) {
    if (type === "NAME" || type === "EMAIL" || type === "CUSTOM") return value.toLowerCase().replace(/\s+/g, " ");
    return value.replace(/[\s().-]/g, "").toLowerCase();
  }

  /**
   * Replace every finding with a placeholder. The same value always gets the
   * same placeholder, and an existing mapping can be passed in so numbering
   * stays stable across several prompts in one conversation.
   */
  function redact(text, options) {
    options = options || {};
    const mapping = options.mapping || { byKey: {}, byToken: {}, counters: {} };
    const findings = findAll(text, options);
    let out = "", last = 0;
    for (const f of findings) {
      // Name parts get the token of the full name they belong to, if any.
      let key = f.type + ":" + norm(f.type, f.value);
      let token = mapping.byKey[key];
      if (!token) {
        mapping.counters[f.type] = (mapping.counters[f.type] || 0) + 1;
        token = `[${f.type}_${mapping.counters[f.type]}]`;
        mapping.byKey[key] = token;
        mapping.byToken[token] = f.value;
      }
      f.token = token;
      out += text.slice(last, f.start) + token;
      last = f.end;
    }
    out += text.slice(last);
    return { text: out, findings, mapping };
  }

  /** Put the original values back (for example in an AI's reply). */
  function restore(text, mapping) {
    if (!mapping || !mapping.byToken) return text;
    return text.replace(/\[([A-Z_]+_\d+)\]/g, (m) => (m in mapping.byToken ? mapping.byToken[m] : m));
  }

  function summarize(findings) {
    const counts = {};
    for (const f of findings) counts[f.type] = (counts[f.type] || 0) + 1;
    return counts;
  }

  return { findAll, redact, restore, summarize, LABELS, GROUPS, SECRET_TYPES: Array.from(SECRET_TYPES), TYPES: Object.keys(LABELS).filter((t) => t !== "CUSTOM"), version: "0.2.0" };
});
