export function isQuickQuestion(question: string): boolean {
  const questionText = question.trim();
  const words = questionText.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0 || words.length > 12 || questionText.length > 100) return false;
  if (/\b(?:arrow|visible|shown|here|above|below|page|slide|window|looking|see|going on|happening|equation|pressure|force|heap|tree|loop|math)\b|[=+*/^]/i.test(questionText)) return false;
  if (/\b(?:and|also|compare|contrast|explain|derive|design|analyze|prove|solve|implement|debug|code|essay|paper|homework|exam|class|course|lecture|assignment|screenshot|screen|image|diagram|this|that|these|those|it|they|we|my|our|your)\b/i.test(questionText)) {
    return false;
  }
  if (/\b(?:circuit|voltage|current|resistor|capacitor|inductor|integral|derivative|matrix|algorithm|function|variable|program|binary|physics|chemistry|biology|history|calculus|algebra|electrical|computer science|engineering)\b/i.test(questionText)) {
    return false;
  }
  // Only discard an automatic screen attachment for unmistakably standalone requests.
  return /^(?:what(?:'s| is) (?:the (?:capital|population|currency|meaning|definition|plural|opposite|abbreviation) of|a synonym for)|who (?:wrote|invented|discovered)|how many (?:seconds|minutes|hours|days|weeks|months|inches|feet|meters|grams) (?:are )?in)\s+\S/i.test(questionText);
}

export function chooseFrontierModel(
  selected: string,
  models: readonly { slug: string }[],
  question: string,
  visual: boolean,
): string {
  if (selected !== "gpt-6.1-terra" || visual || !isQuickQuestion(question)) return selected;

  const frontier = models.find(model => /^gpt-6(?:\.\d+)*-luna$/.test(model.slug));
  return frontier?.slug ?? selected;
}
