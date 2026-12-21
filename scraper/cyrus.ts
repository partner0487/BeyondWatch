/** cyrus123456/Overwatch-2-Hero-Counters 的共用工具：固定版本下載、只讀字面值的 TS 解析、英雄 ID 對應 */
import ts from 'typescript'

export const REPO = 'cyrus123456/Overwatch-2-Hero-Counters'
export const COMMIT = '51ff671994326e7983eda86d5f8f5027906bfcab' // 固定版本，更新時改這裡

/** cyrus 的英雄 ID → 官方 ID（其餘只是底線換連字號或完全相同） */
const HERO_ID: Record<string, string> = { emrey: 'emre', feitianmao: 'jetpack-cat', soldier76: 'soldier-76' }
export const heroId = (id: string) => HERO_ID[id] ?? id.replace(/_/g, '-')
// ---------- 取檔 ----------
export async function fetchSource(file: string) {
  const url = `https://raw.githubusercontent.com/${REPO}/${COMMIT}/src/data/${encodeURIComponent(file)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

// ---------- 只讀字面值的 TS 解析 ----------
const UNRESOLVED = Symbol('unresolved')
export function literal(node: ts.Node): unknown {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression)
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal).filter((v) => v !== UNRESOLVED)
  if (ts.isObjectLiteralExpression(node)) {
    const o: Record<string, unknown> = {}
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) continue
      const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null
      if (key == null) continue
      const v = literal(p.initializer)
      if (v !== UNRESOLVED) o[key] = v
    }
    return o
  }
  return UNRESOLVED
}

export function parse(file: string, text: string) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const lines = text.split(/\r?\n/)
  /** export const NAME = …：回傳初始值的語法節點 */
  const decl = (name: string) => {
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer
      }
    }
    throw new Error(`${file} 找不到 ${name}`)
  }
  /** 節點結尾那一行的行尾註解 */
  const trailingComment = (node: ts.Node) => {
    const line = lines[sf.getLineAndCharacterOfPosition(node.end).line] ?? ''
    return line.match(/\/\/\s*(.*)$/)?.[1].trim() ?? ''
  }
  return { decl, trailingComment, value: (name: string) => literal(decl(name)) }
}

