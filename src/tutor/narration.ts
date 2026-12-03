/** Format the spoken copy without touching the written answer. */
export function narrationText(text: string): string {
  return text
    .replace(/(?:```|~~~)[\s\S]*?(?:(?:```|~~~)|$)/g, " ")
    .replace(/\[([^\]\n]+)\]\([^\n)]*(?:\)|$)/g, "$1")
    .replace(/https?:\/\/[^\s<>]+/gi, "")
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/\\(?:\(|\)|\[|\])|\$|`|\*{2,}|_{2,}|~~/g, "")
    .replace(/(?<=\d|\p{L})\s*\*\s*(?=\d)/gu, " times ")
    .replace(/\*|(?<!\w)_(?=\w)|(?<=\w)_(?!\w)/g, "")
    .replace(/²/g, " squared").replace(/³/g, " cubed")
    .replace(/\^\s*(-?\d+)/g, " to the power of $1")
    .replace(/\s*(<=|>=|≤|≥|≠|=|×|÷|→)\s*/g, (_match, operator: string) => {
      const names: Record<string, string> = {
        "<=": "is at most", ">=": "is at least", "≤": "is at most", "≥": "is at least",
        "≠": "does not equal", "=": "equals", "×": "times", "÷": "divided by", "→": "then",
      };
      return " " + names[operator] + " ";
    })
    .replace(/θ/g, "theta").replace(/π/g, "pi").replace(/°/g, " degrees")
    .replace(/\s+([.,;:!?])/g, "$1").replace(/\s+/g, " ").trim();
}

export class NarrationBuffer {
  private raw = "";
  private spoken = 0;

  push(text: string): string[] {
    this.raw += text;
    return this.take(false);
  }

  finish(): string[] {
    return this.take(true);
  }

  private take(final: boolean): string[] {
    const prose = narrationText(this.raw);
    const remaining = prose.slice(this.spoken).trimStart();
    if (!remaining) return [];
    if (final) {
      this.spoken = prose.length;
      return [remaining];
    }
    const end = Math.max(...Array.from(remaining.matchAll(/[.!?](?=\s)/g), match => match.index! + 1), 0);
    if (!end) return [];
    this.spoken = prose.length - remaining.length + end;
    return [remaining.slice(0, end)];
  }
}
