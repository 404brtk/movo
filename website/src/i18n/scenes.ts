import type { Locale } from "./en";

export const sceneText = {
  en: {
    catLooksBack: "The cat turns round and gives you a look.",
    nightWatch:
      "At two in the morning I put the kettle on. You could see the lamps on the fishing boats, all the way to the north pier. Some nights you counted eleven, some nights only one. Did you ever fall asleep up there? Once, and the dark woke me. The lamp had stopped. I wound the clockwork by hand until it was light, and nobody on the boats ever knew. Did you write it down? Of course. Wind, visibility, lamp, visitors. Next to lamp I put one hour, by hand. My father read it in the morning and poured me a coffee.",
  },
  pl: {
    catLooksBack: "Kot odwraca się i patrzy na ciebie.",
    nightWatch:
      "O drugiej w nocy nastawiłam wodę. Widać było światła na kutrach, aż po północne molo. Czasem naliczyłam jedenaście, a czasem tylko jedno. Czy zdarzyło ci się tam zasnąć? Raz. Obudziła mnie ciemność. Lampa stanęła. Aż do świtu ręcznie nakręcałam mechanizm i nikt na łodziach się nie zorientował. Zapisałaś to? Oczywiście. Wiatr, widoczność, lampa, goście. Przy lampie dopisałam godzinę, ręcznie. Rano ojciec przeczytał wpis i nalał mi kawy.",
  },
} satisfies Record<Locale, Record<string, string>>;
