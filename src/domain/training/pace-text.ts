// Les allures écrites comme les apps de sport (règle d'Antonino du 16/11) : « 20 min @5:30 min/km » ->
// « 20 min · 5:30 /km », « 2:10 min/500 m » -> « 2:10 /500 m ». Une allure en tête (celle d'une récup)
// perd son « @ » ; ailleurs elle suit le volume : « · ». Sert à l'assistant, qui écrit encore des
// lignes de texte, et aux anciennes séances en texte libre (capture du 10/12).
export function appPaces(text: string): string {
  return text
    .replace(/ min\/km/g, " /km")
    .replace(/(?: min)? ?\/ ?500 ?m/g, " /500 m")
    .replace(/^\s*@\s*/, "")
    .replace(/\s*@\s*/g, " · ")
    .trim();
}
