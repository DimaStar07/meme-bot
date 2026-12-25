// Person-name replacement for jokes.
//
// Owner's rule (25.12.2026): every person name in a joke is replaced with the
// channel's recurring cast: Федь, Тихонов, Артемов, Денисов, Давидов, Глебов,
// Марков. The list lives in data/names.json ("replace") so new names can be
// added later without touching code; the same name in one joke maps to the
// same replacement and the grammatical case is kept, so the text stays
// readable.
//
// Detection is dictionary based (common Russian first names, diminutives,
// patronymics, surnames and a few joke-staple characters) instead of "every
// capitalised word": the latter would rewrite Москва, Испания and Марс.
// Feminine names are mapped to the feminine form of a cast surname
// (Тихонова, Артемова, ...) so the agreement in the joke does not break.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES_PATH = join(ROOT, "data", "names.json");

export const DEFAULT_REPLACE_NAMES = [
  "Федь",
  "Тихонов",
  "Артемов",
  "Денисов",
  "Давидов",
  "Глебов",
  "Марков",
];

let replaceCache = null;

// Read the replacement cast. Missing file falls back to the built-in list so
// a broken deploy never stops posts; an empty list disables replacement.
export function loadReplaceNames(path = NAMES_PATH) {
  if (path === NAMES_PATH && replaceCache) return replaceCache;
  let list = DEFAULT_REPLACE_NAMES;
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
      if (Array.isArray(parsed.replace)) {
        list = parsed.replace.map((s) => String(s).trim()).filter(Boolean);
      }
    } catch {
      list = DEFAULT_REPLACE_NAMES;
    }
  }
  if (path === NAMES_PATH) replaceCache = list;
  return list;
}

const CASES = ["nom", "gen", "dat", "acc", "ins", "prep"];
const norm = (s) => String(s).toLowerCase().replace(/ё/g, "е");
const isHushing = (s) => /[гкхжшчщц]$/.test(s);

// ---- Declension tables ---------------------------------------------------
// Each class describes one Russian declension pattern; every form keeps the
// original stem spelling (including ё) and only swaps the ending.
function makeForms(base, cls, gender) {
  const st = (n) => base.slice(0, Math.max(0, base.length - n));
  const low = norm(base);
  const single = { nom: base, gen: base, dat: base, acc: base, ins: base, prep: base };
  let pluralBase;

  switch (cls) {
    case "indecl":
      return [single, { ...single }];
    case "hard": {
      single.gen = base + "а";
      single.dat = base + "у";
      single.acc = gender === "m" ? base + "а" : base;
      single.ins = base + (isHushing(low) ? "ем" : "ом");
      single.prep = base + "е";
      const hush = isHushing(low);
      pluralBase = {
        nom: base + (hush ? "и" : "ы"),
        gen: base + (hush ? "ей" : "ов"),
        dat: base + "ам",
        acc: base + (hush ? "ей" : "ов"),
        ins: base + "ами",
        prep: base + "ах",
      };
      break;
    }
    case "surname-ov": {
      single.gen = base + "а";
      single.dat = base + "у";
      single.acc = base + "а";
      single.ins = base + "ым";
      single.prep = base + "е";
      pluralBase = {
        nom: base + "ы",
        gen: base + "ых",
        dat: base + "ым",
        acc: base + "ых",
        ins: base + "ыми",
        prep: base + "ых",
      };
      break;
    }
    case "surname-ova": {
      const p = st(1); // -а
      single.gen = p + "ой";
      single.dat = p + "ой";
      single.acc = p + "у";
      single.ins = p + "ой";
      single.prep = p + "ой";
      pluralBase = {
        nom: p + "ы",
        gen: p + "ых",
        dat: p + "ым",
        acc: p + "ых",
        ins: p + "ыми",
        prep: p + "ых",
      };
      break;
    }
    case "sky":
    case "sky-f": {
      // -ский / -цкий / -ской / -цкой (and feminine -ская / -цкая) or
      // adjective-like -ой / -ый (Толстой), feminine -ая (Толстая).
      const letEnd = low.slice(-2);
      const p = st(2);
      if (letEnd === "ий") {
        single.gen = p + (gender === "f" ? "ей" : "ого");
        single.dat = p + (gender === "f" ? "ей" : "ому");
        single.acc = gender === "f" ? p + "юю" : p + "ого";
        single.ins = p + (gender === "f" ? "ей" : "им");
        single.prep = p + (gender === "f" ? "ей" : "ом");
        pluralBase = {
          nom: p + (gender === "f" ? "ие" : "ие"),
          gen: p + "их",
          dat: p + "им",
          acc: p + "их",
          ins: p + "ими",
          prep: p + "их",
        };
      } else if (letEnd === "ая" || letEnd === "яя") {
        single.gen = p + "ой";
        single.dat = p + "ой";
        single.acc = p + "ую";
        single.ins = p + "ой";
        single.prep = p + "ой";
        pluralBase = { nom: p + "ые", gen: p + "ых", dat: p + "ым", acc: p + "ых", ins: p + "ыми", prep: p + "ых" };
      } else {
        // -ой / -ый
        single.gen = p + "ого";
        single.dat = p + "ому";
        single.acc = gender === "f" ? p + "ую" : p + "ого";
        single.ins = p + (gender === "f" ? "ой" : "ым");
        single.prep = p + (gender === "f" ? "ой" : "ом");
        pluralBase = { nom: p + (gender === "f" ? "ые" : "ые"), gen: p + "ых", dat: p + "ым", acc: p + "ых", ins: p + "ыми", prep: p + "ых" };
      }
      break;
    }
    case "a": {
      // -а / -я (Петя, Маша, Илья, Никита, Кузьма)
      const p = st(1);
      const endsYa = /я$/.test(low);
      const hush = isHushing(norm(p));
      single.gen = endsYa || hush ? p + "и" : p + "ы";
      single.dat = p + "е";
      single.acc = p + (endsYa ? "ю" : "у");
      single.ins = endsYa ? p + "ей" : hush ? p + "ей" : p + "ой";
      single.prep = p + "е";
      pluralBase = {
        nom: endsYa || hush ? p + "и" : p + "ы",
        gen: p,
        dat: p + "ам",
        acc: p,
        ins: p + "ами",
        prep: p + "ах",
      };
      break;
    }
    case "y": {
      const p = st(1); // -й
      single.gen = p + "я";
      single.dat = p + "ю";
      single.acc = p + "я";
      single.ins = p + "ем";
      single.prep = p + (/и$/.test(norm(p)) ? "и" : "е");
      pluralBase = {
        nom: p + "и",
        gen: p + "ев",
        dat: p + "ям",
        acc: p + "ев",
        ins: p + "ями",
        prep: p + "ях",
      };
      break;
    }
    case "soft-m": {
      const p = st(1); // -ь
      single.gen = p + "я";
      single.dat = p + "ю";
      single.acc = p + "я";
      single.ins = p + "ем";
      single.prep = p + "е";
      pluralBase = { nom: p + "и", gen: p + "ей", dat: p + "ям", acc: p + "ей", ins: p + "ями", prep: p + "ях" };
      break;
    }
    case "soft-f": {
      const p = st(1);
      single.gen = p + "и";
      single.dat = p + "и";
      single.acc = base;
      single.ins = p + "ью";
      single.prep = p + "и";
      pluralBase = { nom: p + "и", gen: p + "ей", dat: p + "ям", acc: p + "ей", ins: p + "ями", prep: p + "ях" };
      break;
    }
    case "iya": {
      const p = st(2); // -ия
      single.gen = p + "и";
      single.dat = p + "и";
      single.acc = p + "ю";
      single.ins = p + "ей";
      single.prep = p + "и";
      pluralBase = { nom: p + "и", gen: p + "й", dat: p + "ям", acc: p + "й", ins: p + "ями", prep: p + "ях" };
      break;
    }
    default:
      return [single, { ...single }];
  }
  return [single, pluralBase];
}

// Names with irregular stems.
const IRREGULAR = {
  петр: {
    nom: "Пётр", gen: "Петра", dat: "Петру", acc: "Петра", ins: "Петром", prep: "Петре",
    nomPl: "Петры", genPl: "Петров", datPl: "Петрам", accPl: "Петров", insPl: "Петрами", prepPl: "Петрах",
  },
  павел: {
    nom: "Павел", gen: "Павла", dat: "Павлу", acc: "Павла", ins: "Павлом", prep: "Павле",
    nomPl: "Павлы", genPl: "Павлов", datPl: "Павлам", accPl: "Павлов", insPl: "Павлами", prepPl: "Павлах",
  },
  лев: {
    nom: "Лев", gen: "Льва", dat: "Льву", acc: "Льва", ins: "Львом", prep: "Льве",
    nomPl: "Львы", genPl: "Львов", datPl: "Львам", accPl: "Львов", insPl: "Львами", prepPl: "Львах",
  },
  любовь: {
    nom: "Любовь", gen: "Любови", dat: "Любови", acc: "Любовь", ins: "Любовью", prep: "Любови",
    nomPl: "Любови", genPl: "Любовей", datPl: "Любовям", accPl: "Любовей", insPl: "Любовями", prepPl: "Любовях",
  },
};
const IRREGULAR_PLURAL = ["nomPl", "genPl", "datPl", "accPl", "insPl", "prepPl"];

// The target name "Федь" is the colloquial form of "Федя": oblique cases
// follow Федя (у Феди, к Феде, с Федей), otherwise the soft declension
// would read as a different name and break the joke.
const TARGET_SPECIAL = {
  федь: {
    nom: "Федь", gen: "Феди", dat: "Феде", acc: "Федю", ins: "Федей", prep: "Феде",
    nomPl: "Феди", genPl: "Федей", datPl: "Федям", accPl: "Федей", insPl: "Федями", prepPl: "Федях",
  },
};

// ---- Dictionary of detected names ------------------------------------------
const MASC_HARD = `Александр Антон Артём Артем Борис Вадим Валентин Виктор Владимир Владислав Вячеслав Глеб Давид Даниил Денис Егор Захар Игнат Иван Кирилл Константин Леонид Максим Макар Марат Марк Мирон Михаил Наум Олег Роман Роберт Артур Альберт Рудольф Руслан Семён Семен Станислав Степан Тарас Тимур Тихон Филипп Эдуард Ярослав Ян Влад Абрам Арон Моисей Соломон Ганс Карл Джон Том Сэм Майк Билл Стив Гарри Рон Джек Фред Ларри Боб Эрик Шерлок Ватсон Холмс Пуаро Мюллер Штирлиц Бендер Воробьянинов Балаганов Козлевич Остап Ипполит Карлсон Печкин Матроскин Шарик Аркаша Толик Славик Толян Юрец Санёк Андрюха Лёха Леха Вован Димон Антоха Колян Петруха Ванюха Рабинович Шелленберг Шмидт Миллер Фёдор Федор`
  .split(/\s+/).filter(Boolean);
const MASC_Y = `Алексей Андрей Аркадий Арсений Анатолий Валерий Василий Виталий Геннадий Георгий Григорий Дмитрий Евгений Матвей Николай Сергей Тимофей Юрий Савелий Иннокентий`
  .split(/\s+/).filter(Boolean);
const MASC_SOFT = `Игорь Лазарь Василь`
  .split(/\s+/).filter(Boolean);
const MASC_A = `Никита Кузьма Фома Данила Гаврила Савва Илья Лука Ваня Вова Вовочка Петя Петька Вася Васька Коля Колька Толя Толька Дима Димка Витя Витька Миша Мишка Саша Сашка Паша Пашка Лёша Лёшка Алёша Алёшка Гоша Гриша Лёва Лева Боря Борька Юра Юрка Костя Серёжа Сережа Серёжка Сережка Максимка Ромка Дениска Антошка Егорка Лёня Леня Жора Стёпа Степа Федя Федька Геша Гена Изя Моня Чебурашка Серёга Серега Мишаня Женя Емеля Иванушка`
  .split(/\s+/).filter(Boolean);
const PATRONYMICS_M = `Александрович Алексеевич Андреевич Антонович Борисович Вадимович Васильевич Викторович Владимирович Владиславович Вячеславович Геннадьевич Григорьевич Данилович Денисович Дмитриевич Евгеньевич Егорович Иванович Иваныч Игоревич Ильич Кириллович Константинович Кузьмич Леонидович Львович Максимович Михайлович Никитич Николаевич Олегович Павлович Петрович Романович Саввич Савельевич Семёнович Семенович Сергеевич Станиславович Степанович Тарасович Тимофеевич Фёдорович Федорович Фомич Юрьевич Яковлевич Абрамович Моисеевич Соломонович Макарович Маркович Наумович Аронович Анатольевич Аркадьевич Валерьевич Витальевич Виталиевич Эдуардович Робертович Артурович Альбертович Рудольфович`
  .split(/\s+/).filter(Boolean);
const FEM_A = `Маша Машка Марина Ольга Оля Лена Ленка Елена Катя Катька Екатерина Наташа Наташка Наталья Татьяна Таня Танька Света Светка Светлана Оксана Ирина Ирка Аня Анька Анна Настя Настька Валя Люба Любка Людмила Люда Людка Надежда Надя Вера Верка Роза Лиля Лилия Клава Клавдия Зина Зинаида Раиса Рая Нина Нонна Зоя Лиза Кристина Вика Виктория Жанна Инна Алина Алиса Даша Дашка Ксюша Олеся Леся Соня Софа Диана Анжела Анфиса Фаина Агата Белла Виолетта Галина Гала Галка Глаша Груша Дуня Клара Лида Лариса Лариска Лера Милана Мила Муся Рита Тамара Тома Тося Фёкла Фекла Фая Шура Эмма Эльза Элла Яна Алла Альбина Ангелина Валентина Варвара Веста Дина Злата Инга Камилла Кира Лола Регина Сабина Стелла Сусанна Эвелина Элеонора Сара Фира Циля Тоня Тонька Ася Люся Карина Полина Ульяна Поля Дарья Марья Софья Агафья Аксинья Елизавета Антонина Анка Алёна Алена Алёнушка Аленушка`
  .split(/\s+/).filter(Boolean);
const PATRONYMICS_F = `Александровна Алексеевна Андреевна Антоновна Борисовна Васильевна Викторовна Владимировна Григорьевна Дмитриевна Евгеньевна Егоровна Ивановна Игоревна Ильинична Кирилловна Константиновна Кузьминична Леонидовна Максимовна Михайловна Никитична Николаевна Олеговна Павловна Петровна Романовна Савельевна Семёновна Семеновна Сергеевна Степановна Тимофеевна Фёдоровна Федоровна Юрьевна Яковлевна Макаровна Марковна Наумовна Ароновна Анатольевна Аркадьевна Валерьевна Витальевна Эдуардовна Робертовна Артуровна Альбертовна Рудольфовна`
  .split(/\s+/).filter(Boolean);
const FEM_IYA = `Анастасия Наталия Юлия Лидия Мария София Ксения Евдокия Ефросинья Прасковья Просковья Виктория Клавдия`
  .split(/\s+/).filter(Boolean);
const FEM_SOFT = `Рахиль Нинель`
  .split(/\s+/).filter(Boolean);
const MASC_INDECL = `Педро Джо Дюма Гюго Шевченко Бондаренко Коваленко Бойко`
  .split(/\s+/).filter(Boolean);
const FEM_INDECL = `Мэри`
  .split(/\s+/).filter(Boolean);
const SURNAMES = `Иванов Петров Сидоров Смирнов Кузнецов Попов Васильев Соколов Михайлов Новиков Фёдоров Морозов Волков Алексеев Лебедев Семёнов Егоров Павлов Козлов Степанов Николаев Орлов Андреев Макаров Никитин Захаров Зайцев Соловьёв Борисов Яковлев Григорьев Романов Воробьёв Сергеев Кузьмин Фролов Александров Дмитриев Королёв Гусев Киселёв Ильин Максимов Поляков Сорокин Виноградов Ковалёв Белов Медведев Антонов Тарасов Жуков Баранов Филиппов Комаров Давыдов Беляев Герасимов Богданов Осипов Матвеев Титов Марков Миронов Крылов Куликов Карпов Власов Мельников Денисов Гаврилов Тихонов Казаков Афанасьев Данилов Савельев Тимофеев Фомин Чернов Абрамов Мартынов Ефимов Федотов Щербаков Назаров Калинин Исаев Быков Маслов Родионов Коновалов Лазарев Воронин Климов Филатов Пономарёв Голубев Прохоров Наумов Потапов Журавлёв Овчинников Трофимов Леонов Соболев Ермаков Колесников Гончаров Емельянов Никифоров Грачёв Пупкин Пупочкин Рабинович Шелленберг Шмидт Миллер Паниковский Пушкин Лермонтов Некрасов Тургенев Чехов Бунин Есенин Гагарин Достоевский`
  .split(/\s+/).filter(Boolean);
const SURNAMES_F = `Иванова Петрова Сидорова Смирнова Кузнецова Попова Васильева Соколова Михайлова Новикова Фёдорова Морозова Волкова Алексеева Лебедева Семёнова Егорова Павлова Козлова Степанова Николаева Орлова Андреева Макарова Никитина Захарова Зайцева Соловьёва Борисова Яковлева Григорьева Романова Воробьёва Сергеева Кузьмина Фролова Александрова Дмитриева Королёва Гусева Киселёва Ильина Максимова Полякова Сорокина Виноградова Ковалёва Белова Медведева Антонова Тарасова Жукова Баранова Филиппова Комарова Давыдова Беляева Герасимова Богданова Осипова Матвеева Титова Маркова Миронова Крылова Куликова Карпова Власова Мельникова Денисова Гаврилова Тихонова Казакова Афанасьева Данилова Савельева Тимофеева Фомина Чернова Абрамова Мартынова Ефимова Федотова Щербакова Назарова Калинина Исаева Быкова Маслова Родионова Коновалова Лазарева Воронина Климова Филатова Пономарёва Голубева Прохорова Наумова Потапова Журавлёва Овчинникова Трофимова Леонова Соболева Ермакова Колесникова Гончарова Емельянова Никифорова Грачёва Пупкина`
  .split(/\s+/).filter(Boolean);
const SURNAMES_ADJ = `Толстой Толстая Достоевский Достоевская`
  .split(/\s+/).filter(Boolean);

// Full name and its diminutives share one replacement name inside a joke
// (Петя and Пётр are the same character). Only the assignment key changes;
// each form is still declined by its own surface pattern.
const BASE_ALIAS = new Map(Object.entries({
  петр: "петр", петя: "петр", петька: "петр", петруха: "петр",
  иван: "иван", ваня: "иван", ванька: "иван", ванюха: "иван", иванушка: "иван",
  владимир: "владимир", вова: "владимир", вовочка: "владимир", вовка: "владимир", володя: "владимир",
  василий: "василий", вася: "василий", васька: "василий", василь: "василий",
  александр: "александр", саша: "александр", сашка: "александр", санек: "александр", санёк: "александр",
  михаил: "михаил", миша: "михаил", мишка: "михаил", мишаня: "михаил",
  павел: "павел", паша: "павел", пашка: "павел",
  дмитрий: "дмитрий", дима: "дмитрий", димка: "дмитрий", димон: "дмитрий",
  сергей: "сергей", сережа: "сергей", серёжа: "сергей", сережка: "сергей", серёжка: "сергей", серега: "сергей", серёга: "сергей",
  андрей: "андрей", андрюха: "андрей", андрюша: "андрей",
  алексей: "алексей", леха: "алексей", лёха: "алексей", леша: "алексей", лёша: "алексей", алеша: "алексей", алёша: "алексей",
  григорий: "григорий", гриша: "григорий",
  степан: "степан", степа: "степан", стёпа: "степан",
  анатолий: "анатолий", толя: "анатолий", толька: "анатолий", толик: "анатолий", толян: "анатолий",
  николай: "николай", коля: "николай", колька: "николай", колян: "николай",
  виктор: "виктор", витя: "виктор", витька: "виктор",
  юрий: "юрий", юра: "юрий", юрка: "юрий", юрец: "юрий",
  константин: "константин", костя: "константин",
  борис: "борис", боря: "борис", борька: "борис",
  семен: "семен", сеня: "семен", сема: "семен", сёма: "семен",
  эдуард: "эдуард", эдик: "эдуард",
  владислав: "владислав", славик: "владислав",
  федя: "федя", федь: "федя", федька: "федя", федор: "федя", фёдор: "федя",
  мария: "мария", маша: "мария", машка: "мария",
  наталья: "наталья", наташа: "наталья", наташка: "наталья",
  татьяна: "татьяна", таня: "татьяна", танька: "татьяна",
  екатерина: "екатерина", катя: "екатерина", катька: "екатерина",
  ольга: "ольга", оля: "ольга",
  елена: "елена", лена: "елена", ленка: "елена",
  светлана: "светлана", света: "светлана", светка: "светлана",
  анна: "анна", аня: "анна", анька: "анна", анка: "анна",
  алёна: "елена", алена: "елена", алёнушка: "елена", аленушка: "елена",
  анастасия: "анастасия", настя: "анастасия", настька: "анастасия",
  любовь: "любовь", люба: "любовь", любка: "любовь",
  людмила: "людмила", люда: "людмила", людка: "людмила",
  надежда: "надежда", надя: "надежда",
  софья: "софья", соня: "софья", софа: "софья",
  дарья: "дарья", даша: "дарья", дашка: "дарья",
  юлия: "юлия", юля: "юлия", юлька: "юлия",
  ксения: "ксения", ксюша: "ксения",
  виктория: "виктория", вика: "виктория",
  елизавета: "елизавета", лиза: "елизавета",
  галина: "галина", галя: "галина", гала: "галина", галка: "галина",
  валентина: "валентина", валя: "валентина",
  раиса: "раиса", рая: "раиса",
  зинаида: "зинаида", зина: "зинаида",
  клавдия: "клавдия", клава: "клавдия",
  антонина: "антонина", тоня: "антонина", тонька: "антонина",
}));

// Names that are also ordinary words: only replace them inside the sentence.
const AMBIGUOUS = new Set(
  `вера надежда любовь роза лилия роман лев киса шарик гена слава мила дуня лена света поля тома`
    .split(/\s+/)
);
// Names used for both men and women: gender is chosen by the verb next to it.
const FLEX = new Set(`саша женя валя шура слава`.split(/\s+/));

// base key -> { cls, gender, names[] }
const KNOWN_CLASS = new Map();
const DETECT = new Map();

function addDetected(list, cls, gender, { baseOverride, surname = false, plural = false } = {}) {
  for (const name of list) {
    const surface = norm(name);
    const key = baseOverride
      ? baseOverride(name)
      : cls === "surname-ova"
        ? surface.slice(0, -1) // "Петрова" and "Петров" are the same cast person
        : BASE_ALIAS.get(surface) || surface;
    if (!KNOWN_CLASS.has(surface)) KNOWN_CLASS.set(surface, { cls, gender, surname });
    if (!KNOWN_CLASS.has(key)) KNOWN_CLASS.set(key, { cls, gender, surname });
    const [single, pluralForms] = makeForms(name, cls, gender);
    const isAmbiguous = AMBIGUOUS.has(surface);
    const isFlex = FLEX.has(surface);
    const make = (c, isPlural) => ({
      base: key,
      canonical: name,
      gender,
      case: c,
      plural: isPlural,
      ambiguous: isAmbiguous,
      flex: isFlex,
      surname,
      indecl: cls === "indecl",
    });
    for (const c of CASES) {
      const form = norm(single[c]);
      const existing = DETECT.get(form);
      const analysis = { ...make(c, false), altAcc: false };
      if (!existing) {
        DETECT.set(form, analysis);
        continue;
      }
      if (existing.base === key && existing.gender === gender) {
        // Animate masculine genitive == accusative: remember the other case
        // and let the context decide later.
        if (c === "acc" && existing.case === "gen") existing.altAcc = true;
        continue;
      }
      // A female surname nominative collides with the male genitive
      // (Иванова = "of Ivanov" / "Ivanova"): keep it as an alternative.
      if (c === "nom" && gender === "f" && cls === "surname-ova" && existing.gender === "m" && existing.case === "gen") {
        existing.altFemNom = { base: key, gender: "f" };
      }
      // First registration wins.
    }
    // Plurals are registered for surnames only: the plural of a diminutive
    // ("Лёва" -> "Лёв") would otherwise steal a real name ("Лев").
    if (!plural) continue;
    for (const c of CASES) {
      const form = norm(pluralForms[c]);
      if (!DETECT.has(form)) DETECT.set(form, make(c, true));
    }
  }
}

addDetected(MASC_HARD, "hard", "m");
addDetected(MASC_Y, "y", "m");
addDetected(MASC_SOFT, "soft-m", "m");
addDetected(MASC_A, "a", "m");
addDetected(PATRONYMICS_M, "hard", "m");
addDetected(MASC_INDECL, "indecl", "m");
addDetected(SURNAMES, "surname-ov", "m", { surname: true, plural: true });
addDetected(SURNAMES_ADJ.filter((n) => /ой$|ый$|ий$/.test(n) && !/ая$/.test(n)), "sky", "m", { surname: true, plural: true });
addDetected(FEM_A, "a", "f");
addDetected(PATRONYMICS_F, "a", "f");
addDetected(FEM_IYA, "iya", "f");
addDetected(FEM_SOFT, "soft-f", "f");
addDetected(FEM_INDECL, "indecl", "f");
addDetected(SURNAMES_F, "surname-ova", "f", { surname: true, plural: true });
addDetected(SURNAMES_ADJ.filter((n) => /ая$/.test(n)), "sky-f", "f", { surname: true, plural: true });

// Irregular stems (Пётр, Павел, Лев, Любовь).
for (const [key, f] of Object.entries(IRREGULAR)) {
  const gender = key === "любовь" ? "f" : "m";
  KNOWN_CLASS.set(key, { cls: "irregular", gender, surname: false });
  for (const c of CASES) {
    const form = norm(f[c]);
    const prev = DETECT.get(form);
    if (prev && prev.base === key) {
      if (c === "acc" && prev.case === "gen") prev.altAcc = true;
      continue;
    }
    if (prev) continue; // an existing simpler name owns this surface form
    DETECT.set(form, {
      base: key, canonical: f.nom, gender, case: c, plural: false,
      ambiguous: AMBIGUOUS.has(key), flex: false, altAcc: false,
      surname: false, indecl: false,
    });
  }
  for (let i = 0; i < CASES.length; i++) {
    const form = norm(f[IRREGULAR_PLURAL[i]]);
    if (!DETECT.has(form)) {
      DETECT.set(form, {
        base: key, canonical: f.nom, gender, case: CASES[i], plural: true,
        ambiguous: AMBIGUOUS.has(key), flex: false, altAcc: false,
        surname: false, indecl: false,
      });
    }
  }
}

// The name Любовь has two genitive/dative/prepositional stems: the person
// name "Любови" and the common noun "любви" (e.g. "ради любви").
if (!DETECT.has("любви")) {
  DETECT.set("любви", {
    base: "любовь", canonical: "Любовь", gender: "f", case: "gen", plural: false,
    ambiguous: true, flex: false, altAcc: false, surname: false, indecl: false,
  });
}

// Федь / Федя / Фёдор and Федька all belong to one person "Федя", so a joke
// mentioning them in different cases still uses one replacement name.
(function registerFedorAliases() {
  const alias = (form, caseName) => {
    DETECT.set(norm(form), {
      base: "федя", canonical: "Федя", gender: "m", case: caseName,
      plural: false, ambiguous: false, flex: false, altAcc: false,
      surname: false, indecl: false,
    });
  };
  // Федь (vocative), Фёдор (full form)
  alias("Федь", "nom");
  alias("Фёдор", "nom"); alias("Федор", "nom");
  alias("Фёдора", "gen"); alias("Федора", "gen");
  alias("Фёдору", "dat"); alias("Федору", "dat");
  alias("Фёдором", "ins"); alias("Федором", "ins");
  alias("Фёдоре", "prep"); alias("Федоре", "prep");
  // Федька
  alias("Федька", "nom");
  alias("Федьки", "gen");
  alias("Федьке", "dat");
  alias("Федьку", "acc");
  alias("Федькой", "ins");
  alias("Федькою", "ins");
  // Note: Федя's own forms (Феди/Феде/Федю/Федей) were already registered
  // above with base "федя" and stay untouched.
})();

// ---- Replacement cast ------------------------------------------------------
function classifyName(name) {
  const key = norm(name);
  if (key === "федь" || key === "федька") return { cls: "a", gender: "m" };
  if (KNOWN_CLASS.has(key)) return KNOWN_CLASS.get(key);
  if (/(ова|ева|ёва|ина|ына)$/.test(key) && key.length > 4) return { cls: "surname-ova", gender: "f" };
  if (/(ов|ев|ёв|ин|ын)$/.test(key) && key.length > 3) return { cls: "surname-ov", gender: "m" };
  if (/(ская|цкая)$/.test(key)) return { cls: "sky-f", gender: "f" };
  if (/(ский|цкий|ской|цкой)$/.test(key)) return { cls: "sky", gender: "m" };
  if (/ая$|яя$/.test(key)) return { cls: "sky-f", gender: "f" };
  if (/[ая]$/.test(key)) return { cls: "a", gender: "f" };
  if (/й$/.test(key)) return { cls: "y", gender: "m" };
  if (/ь$/.test(key)) return { cls: "soft-m", gender: "m" };
  return { cls: "hard", gender: "m" };
}

function targetForms(name, gender) {
  const key = norm(name);
  if (TARGET_SPECIAL[key]) {
    const f = TARGET_SPECIAL[key];
    return [Object.fromEntries(CASES.map((c) => [c, f[c]])), Object.fromEntries(CASES.map((c, i) => [c, f[IRREGULAR_PLURAL[i]]]))];
  }
  if (IRREGULAR[key]) {
    const f = IRREGULAR[key];
    return [Object.fromEntries(CASES.map((c) => [c, f[c]])), Object.fromEntries(CASES.map((c, i) => [c, f[IRREGULAR_PLURAL[i]]]))];
  }
  let single;
  const irr = IRREGULAR[norm(name)];
  if (irr) {
    single = Object.fromEntries(CASES.map((c) => [c, irr[c]]));
    return [single, Object.fromEntries(CASES.map((c, i) => [c, irr[IRREGULAR_PLURAL[i]]]))];
  }
  const { cls, gender: knownGender } = classifyName(name);
  return makeForms(name, cls, gender || knownGender);
}

// Feminine form of a masculine surname in the cast (Тихонов -> Тихонова).
export function femaleFormOf(name) {
  if (!name) return null;
  if (/(ов|ев|ёв|ин|ын)$/.test(name)) return name + "а";
  if (/(ский|цкий)$/.test(name)) return name.replace(/ий$/, "ая");
  if (/ой$/.test(name)) return name.replace(/ой$/, "ая");
  return null;
}

function buildCast(names) {
  return names.map((name, idx) => {
    const meta = classifyName(name);
    const gender = meta.gender === "f" ? "f" : "m";
    const [single, plural] = targetForms(name, gender);
    const formsByGender = { [gender]: { 0: single, 1: plural } };
    if (gender === "m") {
      const femName = femaleFormOf(name);
      if (femName) {
        const [fSingle, fPlural] = targetForms(femName, "f");
        formsByGender.f = { 0: fSingle, 1: fPlural };
      }
    }
    const isSurname = /^(?:surname|sky)/.test(meta.cls);
    return { index: idx, name, gender, formsByGender, isSurname };
  });
}

// ---- Context helpers -------------------------------------------------------
function wordAt(src, start) {
  const before = src.slice(0, start);
  // Last Cyrillic/Latin word before the position (skip spaces, quotes, dashes).
  const m = before.match(/([А-Яа-яЁёA-Za-z-]+)[^А-Яа-яЁёA-Za-z]*$/);
  return m ? m[1] : "";
}

function nextWord(src, end) {
  const rest = src.slice(end);
  const m = rest.match(/^[^А-Яа-яЁёA-Za-z]*([А-Яа-яЁёA-Za-z-]+)/);
  return m ? m[1] : "";
}

const ACC_PREPS = new Set(["на", "в", "во", "за", "под", "про", "через", "сквозь", "об", "обо"]);
const GEN_PREPS = new Set(["у", "от", "до", "для", "без", "около", "возле", "после", "из", "из-за", "из-под", "нет", "много", "мало", "сколько", "кроме", "ради", "вокруг", "среди", "против", "вместо", "мимо"]);
const DAT_PREPS = new Set(["к", "ко", "по"]);
const INS_PREPS = new Set(["с", "со", "над", "перед", "между"]);
const VERB_END = /(?:л|ла|ло|ли|ет|ют|ит|ат|ят|ут|ешь|ишь|ться|лся|лась|лись|ём|ем|у|ю)$/i;
const ACC_VERBS = new Set(["вижу", "знаю", "люблю", "понимаю", "помню", "жду", "ищу", "зову", "беру", "веду", "хочу", "увидел", "увидела", "встретил", "встретила", "спросил", "спросила", "видел", "видела", "знал", "знала", "любил", "любила", "уважаю", "ненавижу", "позвал", "позвала", "нашёл", "нашла", "имею"]);
const SPEECH_VERBS = new Set(["сказал", "сказала", "сказали", "говорит", "говорю", "ответил", "ответила", "крикнул", "крикнула", "позвонил", "позвонила", "написал", "написала", "шепнул", "шепнула", "сообщил", "сообщила", "объяснил", "объяснила", "предложил", "предложила", "приказал", "приказала", "советую", "пожелал", "пожелала", "врёт", "врет", "лжёт", "лжет"]);

// Pick genitive vs accusative for an animate masculine name form.
function pickGenAcc(src, start) {
  const prevRaw = wordAt(src, start);
  if (!prevRaw) return "gen";
  const prev = norm(prevRaw);
  if (ACC_PREPS.has(prev)) return "acc";
  if (GEN_PREPS.has(prev)) return "gen";
  if (ACC_VERBS.has(prev)) return "acc";
  if (VERB_END.test(prev)) return "acc";
  return "gen";
}

// An indeclinable name (Мэри, Педро) shows no case ending; guess the case
// from the preposition or verb right before it.
function pickIndeclCase(src, start) {
  const prev = norm(wordAt(src, start));
  if (!prev) return "nom";
  if (ACC_PREPS.has(prev)) return "acc";
  if (GEN_PREPS.has(prev)) return "gen";
  if (DAT_PREPS.has(prev)) return "dat";
  if (INS_PREPS.has(prev)) return "ins";
  if (SPEECH_VERBS.has(prev)) return "dat";
  if (ACC_VERBS.has(prev)) return "acc";
  if (/(?:дал|дала|подарил|подарила|купил|купила|принёс|принесла|приготовил|приготовила)$/.test(prev)) return "dat";
  if (VERB_END.test(prev)) return "acc";
  return "nom";
}

const FEM_PAST = /(?:[а-яё]{2,}ла|[а-яё]{2,}лась)$/;
const MASC_PAST = /(?:л|лся)$/;
const PLURAL_PAST = /(?:ли|лись)$/;

function nextIsFemPast(src, end) {
  const w = norm(nextWord(src, end));
  return Boolean(w) && FEM_PAST.test(w);
}

function isSentenceStart(before) {
  const s = before.replace(/[ \t]+$/, "");
  if (!s) return true;
  if (/[.!?…]$/.test(s)) return true;
  if (/\n\s*[-—–]\s*$/.test(before)) return true;
  if (/^[\s"'«»„“()\-—–]*$/.test(s)) return true;
  if (/[.!?…]["'»“)\s]*$/.test(s)) return true;
  return false;
}

// In "Вера, Надежда, Любовь" or "Вера и Надежда" an ambiguous name is part
// of a name list even at the start of a sentence.
function looksLikeNameList(src, end, before) {
  const rest = src.slice(end);
  if (/^[ \t]*,[ \t]*[А-ЯЁ][а-яё]+/.test(rest)) return true;
  if (/^[ \t]+и[ \t]+[А-ЯЁ][а-яё]+/.test(rest)) return true;
  const prev = before.match(/([А-ЯЁ][а-яё]+)[ \t]*,[ \t]*$/);
  return Boolean(prev && DETECT.has(norm(prev[1])));
}

// Ambiguous words (Вера, Любовь, Роза, Слава, ...) are ordinary words too.
// At the start of a sentence they are skipped ("Любовь зла"), unless they
// are part of a name list or act as the subject of a past-tense verb
// ("Вера сказала").
const AMBIG_SENTENCE_OK = new Set(["вера", "надежда", "любовь", "света", "лена", "поля", "тома", "мила"]);
const PERSON_ONLY = new Set(["любови"]);
function skipAmbiguous(info, src, start, end, before) {
  if (!info.ambiguous || !isSentenceStart(before)) return false;
  // "Любови" (with the full -ов- stem) is only the person name; the common
  // noun is "любви". So a sentence starting "Любови не было" is a name.
  if (PERSON_ONLY.has(norm(src.slice(start, end)))) return false;
  if (looksLikeNameList(src, end, before)) return false;
  const nw = norm(nextWord(src, end));
  if (AMBIG_SENTENCE_OK.has(info.base) && nw && (FEM_PAST.test(nw) || MASC_PAST.test(nw) || PLURAL_PAST.test(nw))) return false;
  return true;
}

// ---- Replacement -----------------------------------------------------------
function isUpper(w) {
  return w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase();
}

function replaceCore(src, cast) {
  const femalePool = cast.filter((c) => c.formsByGender.f);
  const malePool = cast.filter((c) => c.formsByGender.m);
  if (!malePool.length && !femalePool.length) return src;
  const assignment = new Map(); // `${base}|${gender}` -> cast entry
  const used = new Set(); // cast indices already used in this text
  const flexGender = new Map(); // base -> 'm' | 'f'
  const re = /[А-Яа-яЁёA-Za-z]+/g;
  let out = "";
  let last = 0;
  let m;

  const pickEntry = (baseKey, g, preferSurname) => {
    const all = g === "f" ? femalePool : malePool;
    if (!all.length) return null;
    // Surnames share an assignment between "Петров" and "Петрова": one male
    // cast surname supplies both forms (Тихонов / Тихонова). Other names
    // keep separate male/female assignments.
    const key = preferSurname ? baseKey : `${baseKey}|${g}`;
    if (assignment.has(key)) {
      const prev = assignment.get(key);
      if (prev.formsByGender[g]) return prev;
    }
    const surnamePool = all.filter((c) => c.isSurname);
    const pool = preferSurname && surnamePool.length ? surnamePool : all;
    let pick = pool.find((c) => !used.has(c.index));
    if (!pick) pick = pool[used.size % pool.length];
    used.add(pick.index);
    assignment.set(key, pick);
    return pick;
  };

  while ((m = re.exec(src))) {
    const word = m[0];
    const start = m.index;
    const end = re.lastIndex;
    if (!isUpper(word) || /^[A-Za-z]+$/.test(word)) continue;
    const info = DETECT.get(norm(word));
    if (!info) continue;
    const before = src.slice(0, start);

    // Case and base resolution.
    let baseKey = info.base;
    let gender = info.gender;
    let caseName = info.case;
    if (info.altFemNom && nextIsFemPast(src, end)) {
      // "Иванова пришла" is the female surname, not "of Ivanov".
      baseKey = info.altFemNom.base;
      gender = "f";
      caseName = "nom";
    } else if (info.altAcc && caseName === "gen") {
      caseName = pickGenAcc(src, start);
    }
    if (info.indecl) caseName = pickIndeclCase(src, start);

    if (info.flex) {
      if (!flexGender.has(baseKey)) {
        const nw = norm(nextWord(src, end));
        if (nw && FEM_PAST.test(nw)) flexGender.set(baseKey, "f");
        else if (nw && MASC_PAST.test(nw)) flexGender.set(baseKey, "m");
        else flexGender.set(baseKey, info.gender === "f" ? "f" : "m");
      }
      gender = flexGender.get(baseKey);
    }

    if (skipAmbiguous(info, src, start, end, before)) continue;

    const g = gender === "f" ? "f" : "m";
    const entry = pickEntry(baseKey, g, info.surname);
    if (!entry) continue; // no suitable gender in the cast: keep the name
    const forms = entry.formsByGender[g];
    if (!forms) continue;
    const formSet = forms[info.plural ? 1 : 0] || forms[0];
    let replacement = formSet[caseName] || formSet.nom;
    if (word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase()) {
      replacement = replacement.toUpperCase();
    }
    out += src.slice(last, start) + replacement;
    last = end;
  }
  out += src.slice(last);
  return out;
}

// Replace every detected person name in `text`.
// `names` defaults to data/names.json.
export function replaceNames(text, names = loadReplaceNames()) {
  const src = String(text || "");
  if (!src || !names || !names.length) return src;
  return replaceCore(src, buildCast(names));
}

// Diagnostics / tests: list detected names in a text.
export function debugEntry(word) {
  return DETECT.get(norm(word));
}

export function findNames(text) {
  const src = String(text || "");
  const re = /[А-Яа-яЁё]+/g;
  const found = [];
  let m;
  while ((m = re.exec(src))) {
    const word = m[0];
    if (!isUpper(word)) continue;
    const info = DETECT.get(norm(word));
    if (!info) continue;
    const before = src.slice(0, m.index);
    if (skipAmbiguous(info, src, m.index, re.lastIndex, before)) continue;
    found.push({
      word,
      base: info.base,
      canonical: info.canonical,
      gender: info.gender,
      case: info.case,
      plural: info.plural,
    });
  }
  return found;
}

// Kept for API compatibility with earlier scripts.
export function decline(base, genderHint) {
  const { cls } = classifyName(base);
  const [single] = makeForms(base, cls, genderHint);
  return single;
}
