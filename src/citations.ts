/**
 * 引用编号机制（脚注式）：
 * 抓取到的每条外部素材带一个编号，临时落一份 CSV（编号 / 标题 / 链接 / LLM读取内容），
 * LLM 只看到编号与内容，正文里用 [编号] 作为角标标注出处，
 * 报告生成后由程序在文末追加“1. [标题](引用链接)”的参考资料列表。
 */
export interface Citation {
  id: number;
  title: string;
  url: string;
  /** 实际喂给 LLM 的内容 */
  content: string;
  /** 接口返回的原始内容，便于核对清洗是否失真 */
  raw?: string;
}

/** 引用在参考资料列表中的呈现形式。 */
export function citationLink(citation: Citation): string {
  return `[${citation.title}](${citation.url})`;
}

/** 编号列表 → 临时 CSV：编号,标题,链接,LLM读取内容 */
export function citationsToCsv(citations: Citation[]): string {
  const lines = ["编号,标题,链接,LLM读取内容"];
  for (const c of citations) {
    lines.push(
      [String(c.id), c.title, c.url, c.content]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** 取出正文中出现过的引用编号（支持 [1] 与 [1,2]），升序去重。 */
export function collectCitationIds(markdown: string): number[] {
  const ids = new Set<number>();
  for (const match of markdown.matchAll(/\[(\d+(?:\s*[,，]\s*\d+)*)\]/g)) {
    for (const part of (match[1] ?? "").split(/[,，]/)) {
      const id = Number(part.trim());
      if (Number.isInteger(id) && id > 0) ids.add(id);
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

/**
 * 保留正文角标 [编号]，编号重排为 1..N（正文角标同步更新），
 * 并在文末追加参考资料列表：
 *
 * ## 参考资料
 * 1. [标题](链接)
 */
export function attachReferences(markdown: string, citations: Citation[]): string {
  const used = collectCitationIds(markdown)
    .map((id) => citations.find((c) => c.id === id))
    .filter((c): c is Citation => Boolean(c));
  if (used.length === 0) return markdown;

  // 原始编号 → 连续编号
  const renumber = new Map<number, number>();
  used.forEach((c, index) => renumber.set(c.id, index + 1));

  const body = markdown.replace(/\[(\d+(?:\s*[,，]\s*\d+)*)\]/g, (match, group: string) => {
    const ids = group.split(/[,，]/).map((v) => Number(v.trim()));
    const mapped = ids.map((id) => renumber.get(id)).filter((v): v is number => v !== undefined);
    if (mapped.length === 0) return match;
    return `[${mapped.join(",")}]`;
  });

  const list = used.map((c, index) => `${index + 1}. ${citationLink(c)}`).join("\n");
  return `${body.trimEnd()}\n\n---\n\n## 参考资料\n\n${list}\n`;
}
