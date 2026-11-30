import { describe, expect, it } from "vitest";
import { scoreReadme } from "@/lib/health";
import { isEnglish, mentions, normalise, stripLinks, type Term } from "@/lib/health-terms";

/**
 * The same README in every language. Headings are the ones Gemini really wrote when asked to translate them.
 * [features, tech stack, prerequisites, getting started, installation, configuration, usage, structure, contributing, license]
 */
const LANGUAGES: Record<string, { headings: string[]; prose: string }> = {
  Hindi: { headings: ["सुविधाएँ", "टेक स्टैक", "पूर्वापेक्षाएँ", "आरंभ करना", "इंस्टॉलेशन", "कॉन्फ़िगरेशन", "उपयोग", "प्रोजेक्ट संरचना", "योगदान", "लाइसेंस"], prose: "यह परियोजना विद्यार्थियों को पुस्तकें उधार देने में मदद करती है और सरल है। " },
  Kannada: { headings: ["ವೈಶಿಷ್ಟ್ಯಗಳು", "ತಾಂತ್ರಿಕ ಸ್ಟಾಕ್", "ಪೂರ್ವಾವಶ್ಯಕತೆಗಳು", "ಪ್ರಾರಂಭಿಸುವುದು", "ಅನುಸ್ಥಾಪನೆ", "ಸಂರಚನೆ", "ಬಳಕೆ", "ಪ್ರಾಜೆಕ್ಟ್ ರಚನೆ", "ಕೊಡುಗೆ ನೀಡುವುದು", "ಪರವಾನಗಿ"], prose: "ಈ ಯೋಜನೆಯು ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಪುಸ್ತಕಗಳನ್ನು ನೀಡಲು ಸಹಾಯ ಮಾಡುತ್ತದೆ. " },
  Spanish: { headings: ["Características", "Stack Tecnológico", "Prerrequisitos", "Primeros Pasos", "Instalación", "Configuración", "Uso", "Estructura del Proyecto", "Contribución", "Licencia"], prose: "Este proyecto es una aplicación para prestar los libros de la biblioteca y para que los estudiantes los devuelvan según el plazo. " },
  French: { headings: ["Fonctionnalités", "Stack Technique", "Prérequis", "Pour Commencer", "Installation", "Configuration", "Utilisation", "Structure du Projet", "Contribution", "Licence"], prose: "Ce projet est une application pour prêter les livres de la bibliothèque aux étudiants avec une interface simple dans le navigateur. " },
  German: { headings: ["Funktionen", "Technologie-Stack", "Voraussetzungen", "Erste Schritte", "Installation", "Konfiguration", "Verwendung", "Projektstruktur", "Mitwirken", "Lizenz"], prose: "Dieses Projekt ist eine Anwendung für das Ausleihen von Büchern und wird von den Studierenden mit einem Konto verwendet. " },
  Japanese: { headings: ["機能", "技術スタック", "前提条件", "はじめに", "インストール", "設定", "使い方", "プロジェクト構成", "コントリビューション", "ライセンス"], prose: "このプロジェクトは学生に本を貸し出すためのアプリケーションです。" },
  Portuguese: { headings: ["Funcionalidades", "Tecnologias", "Pré-requisitos", "Primeiros Passos", "Instalação", "Configuração", "Uso", "Estrutura do Projeto", "Contribuindo", "Licença"], prose: "Este projeto é uma aplicação para emprestar os livros da biblioteca aos estudantes e não precisa de uma conta, pelo que é simples. " },
  Tamil: { headings: ["அம்சங்கள்", "தொழில்நுட்ப அடுக்கு", "முன் தேவைகள்", "தொடங்குதல்", "நிறுவுதல்", "உள்ளமைவு", "பயன்பாடு", "திட்ட அமைப்பு", "பங்களித்தல்", "உரிமம்"], prose: "இந்தத் திட்டம் மாணவர்களுக்கு புத்தகங்களை வழங்க உதவுகிறது. " },
  Telugu: { headings: ["ఫీచర్లు", "టెక్ స్టాక్", "ముందస్తు అవసరాలు", "ప్రారంభించడం", "ఇన్‌స్టాలేషన్", "కాన్ఫిగరేషన్", "వినియోగం", "ప్రాజెక్ట్ నిర్మాణం", "కాంట్రిబ్యూటింగ్", "లైసెన్స్"], prose: "ఈ ప్రాజెక్ట్ విద్యార్థులకు పుస్తకాలు ఇవ్వడానికి సహాయపడుతుంది. " },
  Bengali: { headings: ["বৈশিষ্ট্যসমূহ", "প্রযুক্তি স্ট্যাক", "পূর্বশর্ত", "শুরু করা", "ইনস্টলেশন", "কনফিগারেশন", "ব্যবহার", "প্রজেক্ট স্ট্রাকচার", "অবদান রাখা", "লাইসেন্স"], prose: "এই প্রকল্পটি শিক্ষার্থীদের বই ধার দিতে সাহায্য করে। " },
  Arabic: { headings: ["الميزات", "التقنيات المستخدمة", "المتطلبات الأساسية", "البدء بالعمل", "التثبيت", "الإعداد", "الاستخدام", "هيكل المشروع", "المساهمة", "الرخصة"], prose: "يساعد هذا المشروع الطلاب على استعارة الكتب من المكتبة بسهولة. " },
  Italian: { headings: ["Funzionalità", "Stack Tecnologico", "Prerequisiti", "Per Iniziare", "Installazione", "Configurazione", "Utilizzo", "Struttura del Progetto", "Contributi", "Licenza"], prose: "Questo progetto è una applicazione per prestare i libri della biblioteca agli studenti con una interfaccia che sono tutti in grado di usare. " },
  Chinese: { headings: ["特性", "技术栈", "先决条件", "开始使用", "安装", "配置", "用法", "项目结构", "贡献", "许可证"], prose: "这个项目帮助学生从图书馆借阅书籍，并且非常容易使用和维护。" },
  Russian: { headings: ["Возможности", "Технологический стек", "Требования", "Начало работы", "Установка", "Настройка", "Использование", "Структура проекта", "Участие в разработке", "Лицензия"], prose: "Этот проект помогает студентам брать книги в библиотеке. " },
  Korean: { headings: ["기능", "기술 스택", "사전 요구사항", "시작하기", "설치", "설정", "사용법", "프로젝트 구조", "기여하기", "라이선스"], prose: "이 프로젝트는 학생들이 도서관에서 책을 빌릴 수 있도록 도와줍니다. " },
};
const ENGLISH = {
  headings: ["Features", "Tech Stack", "Prerequisites", "Getting Started", "Installation", "Configuration", "Usage", "Project Structure", "Contributing", "License"],
  prose: "This project is an application that lends the books of the library to students and is simple to use for everyone. ",
};

/** `without` leaves sections out by position. No code or list gives a section away: only its heading does. */
function readme({ headings, prose }: { headings: string[]; prose: string }, without: number[] = []) {
  const [features, stack, prereq, start, install, config, usage, structure, contributing, license] = headings;
  const block = "```bash\nnpm run something\n```";
  const sections: [number, string][] = [
    [0, `## ${features}\n\n${prose}`], [1, `## ${stack}\n\n${prose}`], [2, `### ${prereq}\n\n${prose}`], [3, `## ${start}\n\n${prose}`], [4, `### ${install}\n\n${block}`],
    [5, `### ${config}\n\n${prose}`], [6, `## ${usage}\n\n${block}`], [7, `## ${structure}\n\n${prose}`], [8, `## ${contributing}\n\n${prose}`], [9, `## ${license}\n\n${prose}`],
  ];
  return `# Biblio\n\n${prose.repeat(8)}\n\n${sections.filter(([n]) => !without.includes(n)).map(([, s]) => s).join("\n\n")}\n\n${block}\n`;
}

describe("a translated README scores what its English twin does", () => {
  const groups: [string, number[]][] = [
    ["complete", []],
    ["without features", [0]],
    ["without stack and prerequisites", [1, 2]],
    ["without getting started and installation", [3, 4]],
    ["without configuration", [5]],
    ["without usage", [6]],
    ["without structure", [7]],
    ["without contributing", [8]],
    ["without license", [9]],
  ];
  const twins = new Map(groups.map(([name, without]) => [name, scoreReadme(readme(ENGLISH, without))]));

  it("the English twin loses points for every missing section", () => {
    expect(twins.get("complete")!.score).toBe(95); // everything but badges
    for (const [name] of groups.slice(1)) expect(twins.get(name)!.score).toBeLessThan(95);
  });

  describe.each(Object.keys(LANGUAGES))("%s", (language) => {
    it("is not mistaken for English", () => expect(isEnglish(readme(LANGUAGES[language]))).toBe(false));
    it.each(groups)("%s", (name, without) => {
      const got = scoreReadme(readme(LANGUAGES[language], without));
      const failed = (h: typeof got) => h.checks.filter((c) => !c.passed).map((c) => c.id);
      expect(failed(got)).toEqual(failed(twins.get(name)!));
    });
    it("also when Gemini keeps the headings in English", () => {
      expect(scoreReadme(readme({ headings: ENGLISH.headings, prose: LANGUAGES[language].prose })).score).toBe(95);
    });
  });
});

describe("look-alike words", () => {
  it.each<[string, Term]>([
    ["ಸಂರಚನೆ", "structure"], // Kannada: configuration, contains "structure"
    ["开始使用", "usage"], // Chinese: getting started, contains "use"
    ["使用技术", "usage"], // Chinese: technologies used
    ["使用技術", "usage"], // Japanese: technologies used
    ["التقنيات المستخدمة", "usage"], // Arabic: technologies used
    ["بدء الاستخدام", "usage"], // Arabic: getting started
    ["उपयोग की गई तकनीकें", "usage"], // Hindi: technologies used
    ["사용 기술", "usage"], // Korean: technologies used
    ["Tecnologías utilizadas", "usage"],
    ["Tecnologie utilizzate", "usage"],
    ["Technologies utilisées", "usage"],
    ["Usos anteriores abusivos", "install"],
    ["Recuso", "usage"],
  ])("%s is not %s", (heading, term) => expect(mentions(normalise(heading), term)).toBe(false));

  it("reads words written with or without invisible joiners", () => {
    expect(mentions(normalise("ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ"), "install")).toBe(true);
    expect(mentions(normalise("ಇನ್ಸ್ಟಾಲ್ ಮಾಡಿ"), "install")).toBe(true);
    expect(mentions(normalise("ఇన్‌స్టాలేషన్"), "install")).toBe(true);
  });
});

describe("English documents", () => {
  it.each([
    ["ordinary prose", "# Tool\n\nThis is a tool that helps you with the build of your app. It is fast and simple to use for everyone on the team, and you can extend it."],
    ["a short README", "# Tiny\n\nhello"],
    ["bullets and identifiers only", `# x\n\n${"- fooBar bazQux option value\n".repeat(30)}`],
    ["a link to translations", "# Tool\n\nEnglish | [中文](README.zh.md) | [हिन्दी](README.hi.md)\n\nThis is a tool that helps you with the build of your app and is easy to use."],
    ["foreign names in code", `# Tool\n\nThis is a tool for the web and it is used by you.\n\n\`\`\`\n${"日本語のコメント ".repeat(50)}\n\`\`\``],
    ["nothing", ""],
  ])("recognises %s", (_, md) => expect(isEnglish(md)).toBe(true));

  it("never earn points from a foreign word", () => {
    const md = `# Tool\n\n${"This is a tool that helps you with the work of the team. ".repeat(4)}\n\n## Uso\n\n## Instalación\n\n## Estructura\n`;
    expect(scoreReadme(md).checks.filter((c) => ["install", "usage", "structure"].includes(c.id)).map((c) => c.passed)).toEqual([false, false, false]);
  });
});

describe("a language without a word list", () => {
  const thai = "โครงการนี้ช่วยให้นักเรียนยืมหนังสือจากห้องสมุดได้อย่างง่ายดาย ";
  const full = `# ห้องสมุด\n\n${thai.repeat(12)}\n\n## ก\n\n- Node.js\n- PostgreSQL\n- Express\n\n## ข\n\n\`\`\`bash\nnpm install\n\`\`\`\n\n\`DATABASE_URL\`\n\n## ค\n\n\`\`\`bash\ncurl http://localhost:3000/books\n\`\`\`\n\n## ง\n\n\`\`\`text\n├── src\n└── package.json\n\`\`\`\n\n## จ\n\nPull Request\n\n## ฉ\n\nMIT\n`;

  it("is judged by what its sections contain", () => {
    const missing = scoreReadme(full).checks.filter((c) => !c.passed).map((c) => c.id);
    expect(missing).toEqual(["badges"]);
  });

  it("still loses points for what is not there", () => {
    const score = (md: string) => scoreReadme(md).score;
    expect(score(full.replace("npm install", "echo hi"))).toBe(score(full) - 15);
    expect(score(full.replace(/curl \S+/, "echo hi"))).toBe(score(full) - 15);
    expect(score(full.replace("MIT", "-"))).toBe(score(full) - 5);
  });

  it("content alone earns nothing in a language whose headings can be read", () => {
    const { prose } = LANGUAGES.Hindi;
    const md = `# x\n\n${prose.repeat(8)}\n\n## सुविधाएँ\n\n## टेक स्टैक\n\n\`\`\`bash\nnpm install\ncurl http://localhost:3000\n\`\`\`\n`;
    expect(scoreReadme(md).checks.filter((c) => ["install", "usage"].includes(c.id)).map((c) => c.passed)).toEqual([false, false]);
  });
});

describe("stripLinks", () => {
  const slow = (md: string) => md.replace(/!?\[[^\]]*\]\([^)]*\)/g, "");

  it.each(["a [b](c) d", "![i](u)", "[![badge](u)](link)", "[a][b](c)", "[a](b", "[a]", "[](", "![", "!![a](b)", "[a](b)(c)", "[a\nb](c\nd)", "[[a](b)](c)", "[a](b)![c](d)", "a]b(c)[d](e)", "x[a] (b) [c](d)", "![a](b)!", ""])("%j", (md) =>
    expect(stripLinks(md)).toBe(slow(md)),
  );

  it("agrees with the expression it replaces on 20,000 random strings", () => {
    let seed = 42;
    const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 20_000; i++) {
      const md = Array.from({ length: rand(24) }, () => "[]()!a \n"[rand(8)]).join("");
      expect(stripLinks(md), JSON.stringify(md)).toBe(slow(md));
    }
  });

  it("can keep the label", () => expect(stripLinks("see [the docs](u) now", true)).toBe("see  the docs  now"));
});

describe("hostile input", () => {
  it.each([
    ["brackets", "[".repeat(60_000)],
    ["brackets around nothing", `${"[".repeat(60_000)}](`],
    ["images", "![".repeat(30_000)],
    ["half links", "[a](".repeat(15_000)],
    ["labels without targets", "[a]".repeat(20_000)],
    ["angle brackets", "<".repeat(60_000)],
    ["backticks", "`".repeat(60_000)],
    ["open fences", "```\n".repeat(15_000)],
    ["one endless Hindi word", "क".repeat(60_000)],
    ["headings", "# स\n".repeat(15_000)],
    ["Cyrillic near-misses", "переменн".repeat(8_000)],
  ])("%s are scored quickly", (_, md) => {
    const start = performance.now();
    scoreReadme(md);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
