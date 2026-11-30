/**
 * How the sections of a README are called in other languages, so that a translated README scores what
 * its English twin would. Only consulted for documents that are not in English (see `isEnglish`).
 *
 * Entries are regular expression fragments. In alphabets with word spacing a Latin or Cyrillic entry has
 * to start a word ("struktur" needs a leading * to be found inside "Projektstruktur"); other scripts are
 * matched anywhere. Exceptions such as `(?<!ಸಂ)ರಚನೆ` keep look-alikes apart: ರಚನೆ is "structure", ಸಂರಚನೆ is
 * "configuration".
 */

export type Term = "install" | "usage" | "features" | "stack" | "structure" | "config" | "license" | "contributing";

const TERMS: Record<Term, string[]> = {
  install: [
    "instala", "primeros pasos", "primeiros passos", "comenz", "começ", "empez", "iniciando", "inicio rápido", "início rápido", "puesta en marcha",
    "démarr", "commencer", "mise en route", "prise en main", "premiers pas", "erste schritte", "einrichtung", "schnellstart", "loslegen",
    "iniziare", "avvio rapido", "primi passi", "установк", "начало работы", "быстрый старт", "начать",
    "स्थापन", "स्थापित", "इंस्टॉल", "इंस्टाल", "इन्स्टॉल", "आरंभ", "आरम्भ", "प्रारंभ", "प्रारम्भ", "शुरुआत", "शुरू", "सेटअप", "सेट अप",
    "ಸ್ಥಾಪನೆ", "ಸ್ಥಾಪಿಸ", "ಅನುಸ್ಥಾಪ", "ಇನ್ಸ್ಟಾಲ್", "ಪ್ರಾರಂಭ", "ಆರಂಭ", "ಶುರು", "ಸೆಟಪ್", "ಸೆಟ್ಅಪ್",
    "インストール", "はじめ", "始め方", "セットアップ", "導入", "クイックスタート", "安装", "安裝", "开始", "開始", "入门", "入門", "快速上手", "설치", "시작",
    "تثبيت", "البدء", "بدء", "நிறுவ", "தொடங்க", "துவங்க", "இன்ஸ்டால்", "ఇన్స్టాల", "స్థాపన", "ప్రారంభ", "ইনস্টল", "ইন্সটল", "স্থাপন", "শুরু",
  ],
  usage: [
    "uso(?!\\p{L})", "cómo usar", "como usar", "cómo utilizar", "como utilizar", "utilización", "utilização", "ejemplo", "exemplo", "exemple", "utilisation", "mode d.emploi",
    "*verwendung", "*nutzung", "*beispiel", "utilizzo", "come usare", "esemp", "использовани", "применени", "пример",
    "उपयोग(?! (की|किए|में|होने))", "प्रयोग(?! (की|किए|में))", "इस्तेमाल", "उदाहरण", "डेमो", "ಬಳಕೆ", "ಬಳಸುವ", "ಉಪಯೋಗ", "ಉದಾಹರಣೆ", "ಡೆಮೊ",
    "使い方", "使用方法", "使用例", "使用法", "利用方法", "利用例", "リクエスト例", "サンプル", "デモ", "用法", "(?<!开始|開始)使用(?!技[术術]|的)", "示例", "例子", "範例",
    "사용(?! ?기술|된|한)", "예제", "예시", "(?<!بدء ال)(?<!بدء )استخدام", "مثال", "أمثلة",
    "பயன்பாடு", "பயன்படுத்தும் முறை", "எடுத்துக்காட்டு", "உதாரண", "వినియోగ", "ఉపయోగ(?!ించిన)", "వాడుక", "వాడకం", "ఉదాహరణ", "ব্যবহার", "উদাহরণ",
  ],
  features: [
    "característica", "caracteristica", "funcionalidad", "descripción general", "visión general", "visão geral", "recursos", "resumen", "acerca", "sobre",
    "fonctionnalité", "caractéristique", "aperçu", "présentation", "à propos", "vue d.ensemble", "*funktion", "merkmal", "eigenschaft", "überblick", "übersicht", "über ",
    "funzionalità", "caratteristic", "panoramica", "возможност", "особенност", "функци", "обзор", "о проекте",
    "विशेषता", "विशेषताएँ", "सुविधा", "फीचर", "फ़ीचर", "अवलोकन", "परिचय", "के बारे में", "ವೈಶಿಷ್ಟ್ಯ", "ಸೌಲಭ್ಯ", "ಅವಲೋಕನ", "ಮೇಲ್ನೋಟ", "ಸ್ಥೂಲನೋಟ", "ಪರಿಚಯ", "ಬಗ್ಗೆ", "ಫೀಚರ್",
    "機能", "特徴", "特長", "概要", "について", "特性", "特点", "特點", "功能", "概述", "概览", "简介", "介绍", "关于", "기능", "특징", "개요", "소개",
    "ميزات", "مميزات", "خصائص", "مزايا", "نظرة عامة", "حول", "அம்ச", "சிறப்பு", "கண்ணோட்ட", "மேலோட்ட", "பற்றி", "அறிமுக",
    "ఫీచర్", "లక్షణ", "విశేష", "అవలోకన", "పరిచయ", "గురించి", "సౌలభ్య", "বৈশিষ্ট্য", "ফিচার", "ওভারভিউ", "পরিচিতি", "সম্পর্কে", "সংক্ষিপ্ত",
  ],
  stack: [
    "tecnolog", "requisit", "pré-requisit", "prerrequisit", "dependencia", "dependência", "technique", "prérequis", "dépendance", "technik", "*voraussetzung", "*anforderung", "*abhängigkeit",
    "dipendenz", "технолог", "стек", "*требовани", "зависимост", "предварительн",
    "तकनीक", "प्रौद्योगिकी", "टेक", "स्टैक", "आवश्यकता", "आवश्यकताएँ", "पूर्वापेक्षा", "पूर्वावश्यक", "पूर्व-आवश्यक", "निर्भरता", "ತಂತ್ರಜ್ಞಾನ", "ತಾಂತ್ರಿಕ", "ಟೆಕ್", "ಸ್ಟಾಕ್", "ಸ್ಟ್ಯಾಕ್", "ಅವಶ್ಯಕ", "ಪೂರ್ವಾಪೇಕ್ಷ", "ಅಗತ್ಯ", "ಅವಲಂಬನೆ",
    "技術", "技术", "スタック", "前提", "先决条件", "先決條件", "要件", "要求", "必要", "必須", "依存", "依赖", "需求", "기술", "스택", "요구", "필수", "사전", "전제", "의존",
    "تقني", "متطلبات", "تبعيات", "தொழில்நுட்ப", "முன் ?தேவை", "தேவைகள்", "முன்நிபந்தனை", "டெக்", "టెక్", "సాంకేతిక", "స్టాక్", "అవసరాలు", "ముందస్తు", "প্রযুক্তি", "টেক", "স্ট্যাক", "পূর্বশর্ত", "প্রয়োজন", "আবশ্যক", "নির্ভরতা",
  ],
  structure: [
    "estructura", "estrutura", "arquitectura", "arquitetura", "carpeta", "pasta", "arborescence", "*struktur", "*architektur", "*aufbau", "*ordner", "*endpunkt", "*schnittstelle",
    "struttura", "architettura", "cartell", "структур", "архитектур", "папк", "эндпоинт", "конечные точки",
    "संरचना", "ढांचा", "ढाँचा", "आर्किटेक्चर", "फ़ोल्डर", "फोल्डर", "एपीआई", "एंडपॉइंट", "(?<!ಸಂ)ರಚನೆ", "ಎಪಿಐ", "ವಾಸ್ತುಶಿಲ್ಪ", "ಆರ್ಕಿಟೆಕ್ಚರ್", "ವಿನ್ಯಾಸ", "ಫೋಲ್ಡರ್", "ಎಂಡ್ಪಾಯಿಂಟ್",
    "構成", "構造", "アーキテクチャ", "エンドポイント", "ディレクトリ", "フォルダ", "结构", "結構", "架构", "架構", "目录", "接口", "端点", "구조", "아키텍처", "폴더", "엔드포인트",
    "هيكل", "بنية", "معمارية", "واجهة برمجة", "نقاط النهاية", "مجلد", "அமைப்பு", "ஏபிஐ", "నిర్మాణ", "స్ట్రక్చర్", "ఏపీఐ", "ఆర్కిటెక్చర్", "স্ট্রাকচার", "কাঠামো", "গঠন", "আর্কিটেকচার", "এপিআই",
  ],
  config: [
    "variables? de entorno", "variables? d.environnement", "vari[áa]ve(l|is) de ambiente", "variabil[ei] d.ambiente", "configura", "configurer", "umgebungsvariable", "konfigur",
    "переменн\\p{L}+ (окружения|среды)", "настройк", "конфигурац", "कॉन्फ़िगर", "कॉन्फिगर", "विन्यास", "पर्यावरण चर", "परिवेश चर", "एनवायरनमेंट", "एन्वायरनमेंट", "ಸಂರಚನೆ", "ಕಾನ್ಫಿಗರ", "ಪರಿಸರ ವೇರಿಯಬಲ್", "ಪರಿಸರ ಚರ", "ಎನ್ವಿರಾನ್ಮೆಂಟ್",
    "環境変数", "設定", "环境变量", "環境變數", "配置", "환경 ?변수", "설정", "متغيرات? البيئة", "التكوين", "الإعدادات", "الإعداد", "تهيئة", "உள்ளமைவு", "சூழல் மாறி", "కాన్ఫిగ", "ఎన్విరాన్మెంట్", "পরিবেশ ভেরিয়েবল", "কনফিগার", "এনভায়রনমেন্ট",
  ],
  license: ["licencia", "licença", "licenza", "lizenz", "лицензи", "लाइसेंस", "लाइसेन्स", "अनुज्ञप्ति", "ಪರವಾನಗಿ", "ಲೈಸೆನ್ಸ್", "ライセンス", "许可", "許可", "授权", "授權", "라이선스", "라이센스", "رخصة", "ترخيص", "உரிம", "லைசென்ஸ்", "లైసెన్స్", "লাইসেন্স"],
  contributing: ["contribu", "mitwirk", "beitrag", "beiträge", "mitmachen", "участие", "вклад", "योगदान", "ಕೊಡುಗೆ", "貢献", "コントリビュ", "贡献", "貢獻", "기여", "مساهم", "المساهم", "பங்களி", "కాంట్రిబ్యూ", "సహకార", "సహకరి", "తోడ్పా", "অবদান"],
};

/** Same text, one spelling: compatibility forms, case and the invisible joiners Indian scripts use. */
export const normalise = (s: string) => s.normalize("NFKC").replace(/[​-‍﻿]/g, "").toLowerCase();

const WORD_START = /^[\p{Script=Latin}\p{Script=Cyrillic}]/u;
const compiled = Object.fromEntries(
  Object.entries(TERMS).map(([term, list]) => {
    const parts = list.map((raw) => {
      const anywhere = raw.startsWith("*");
      const source = normalise(anywhere ? raw.slice(1) : raw).replace(/\\p\{l\}/g, "\\p{L}");
      return !anywhere && WORD_START.test(source) ? `(?<!\\p{L})(?:${source})` : source;
    });
    return [term, new RegExp(parts.join("|"), "u")];
  }),
) as Record<Term, RegExp>;

/** `text` must already be normalised. */
export const mentions = (text: string, term: Term) => compiled[term].test(text);

/**
 * Removes Markdown links and images, or replaces them by their label. Same result as the expression
 * /!?\[[^\]]*\]\([^)]*\)/g, whose running time is quadratic: a file of 60,000 brackets took it 39 s.
 */
export function stripLinks(md: string, keepLabel = false): string {
  let out = "";
  let copied = 0;
  let close = -1; // the next "]" and ")" at or after the point being looked at
  let paren = -1;
  for (let open = md.indexOf("["); open >= 0; open = md.indexOf("[", open + 1)) {
    if (close <= open) close = md.indexOf("]", open + 1);
    if (close < 0) break;
    if (md[close + 1] !== "(") continue;
    if (paren < close + 2) paren = md.indexOf(")", close + 2);
    if (paren < 0) break;
    const start = open > copied && md[open - 1] === "!" ? open - 1 : open;
    out += md.slice(copied, start) + (keepLabel ? ` ${md.slice(open + 1, close)} ` : "");
    copied = paren + 1;
    open = paren;
  }
  return out + md.slice(copied);
}

const ENGLISH = new Set("the and of is with this that your you are for to it be from can will".split(" "));
const OTHER = new Set(
  (
    "el los las del una para por que es según también le les des une pour avec dans est et vous votre sur ce cette au aux du " +
    "der das und ein eine einen mit für ist nicht von zu auf wird werden sie dem den il gli della dello delle di per che questo sono " +
    "os uma com não ou seu sua pelo pela são esse este em ao"
  ).split(" "),
);

/** Judged by the prose alone: code, links and identifiers are English in every language. */
export function isEnglish(markdown: string): boolean {
  const code = markdown.replace(/```[\s\S]*?(```|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  const prose = stripLinks(code, true).replace(/https?:\S+|<[^<>]*>/g, " ");
  const letters = prose.match(/\p{L}/gu)?.length ?? 0;
  const latin = prose.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (letters - latin > letters * 0.2) return false;
  const words = prose.toLowerCase().match(/\p{L}+/gu) ?? [];
  const english = words.filter((w) => ENGLISH.has(w)).length;
  const other = words.filter((w) => OTHER.has(w)).length;
  return words.length < 25 || other <= english * 1.5 || other < words.length * 0.06;
}

/**
 * For languages without entries above: recognise a section by what is in it. Used only when the headings
 * cannot be read at all, so it never adds points to a README in a language we know.
 */
const CODE = /```[^\n]*\n([\s\S]*?)(?:```|$)/g;
export function looksLike(markdown: string, term: Term): boolean {
  const code = [...markdown.matchAll(CODE)].map((m) => m[1]).join("\n");
  const prose = markdown.replace(CODE, "\n");
  switch (term) {
    case "install":
      return /\b(npm (i|install|ci)|yarn|pnpm (i|install|add)|pip3? install|poetry install|bundle install|composer install|go (get|install|mod)|cargo (build|install)|mvnw?|gradlew?|docker|git clone|apt(-get)? install|brew install|conda)\b/.test(code);
    case "usage":
      return /\bcurl\b|\bfetch\(|https?:\/\/(localhost|127\.0\.0\.1)/.test(code);
    case "features":
      return (prose.match(/^[-*+] \S.*$/gm) ?? []).length >= 3;
    case "stack":
      return new Set(prose.match(/\b(Node(\.js)?|Python|Java|React|Vue|Angular|Svelte|Next\.js|Express|Flask|Django|FastAPI|Spring|PostgreSQL|MySQL|MongoDB|Redis|Docker|TypeScript|JavaScript|Go|Rust|PHP|Laravel|Ruby|Rails|pandas|NumPy)\b/g) ?? []).size >= 2;
    case "structure":
      return /[├└]──/.test(code);
    case "config":
      return /`[A-Z][A-Z0-9]+_[A-Z0-9_]+`|\.env\b/.test(markdown);
    case "license":
      return /\b(MIT|Apache|GPL|BSD|MPL|ISC|Unlicense|LICENSE)\b/.test(prose);
    case "contributing":
      return /\b(pull requests?|PRs?|fork|issues?)\b/i.test(prose);
  }
}
