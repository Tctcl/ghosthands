import { Fragment, memo, type CSSProperties, type ReactNode } from "react";
import {
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownList,
  type MarkdownTable,
} from "./markdown";

function inlineNodes(nodes: readonly MarkdownInline[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return <Fragment key={index}>{node.text}</Fragment>;
      case "code":
        return <code key={index}>{node.text}</code>;
      case "break":
        return <br key={index} />;
      case "strong":
        return <strong key={index}>{inlineNodes(node.children)}</strong>;
      case "em":
        return <em key={index}>{inlineNodes(node.children)}</em>;
      case "link":
        return (
          <a key={index} href={node.url} target="_blank" rel="noreferrer" title={node.url}>
            {inlineNodes(node.children)}
          </a>
        );
    }
  });
}

function alignStyle(align: MarkdownTable["align"][number]): CSSProperties | undefined {
  return align === undefined ? undefined : { textAlign: align };
}

function Table({ block }: { readonly block: MarkdownTable }): ReactNode {
  return (
    <div className="agent-markdown-table">
      <table>
        <thead>
          <tr>
            {block.header.map((cell, column) => (
              <th key={column} style={alignStyle(block.align[column])}>
                {inlineNodes(cell)}
              </th>
            ))}
          </tr>
        </thead>
        {block.rows.length > 0 && (
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, column) => (
                  <td key={column} style={alignStyle(block.align[column])}>
                    {inlineNodes(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

function List({ block }: { readonly block: MarkdownList }): ReactNode {
  const items = block.items.map((item, index) => (
    <li key={index}>
      {inlineNodes(item.inlines)}
      {item.lists.map((child, childIndex) => (
        <List key={childIndex} block={child} />
      ))}
    </li>
  ));
  if (block.ordered) {
    return <ol start={block.start === 1 ? undefined : block.start}>{items}</ol>;
  }
  return <ul>{items}</ul>;
}

function headingTag(level: number): "h1" | "h2" | "h3" | "h4" | "h5" | "h6" {
  switch (level) {
    case 1:
      return "h1";
    case 2:
      return "h2";
    case 3:
      return "h3";
    case 4:
      return "h4";
    case 5:
      return "h5";
    default:
      return "h6";
  }
}

function blockNode(block: MarkdownBlock, index: number): ReactNode {
  switch (block.type) {
    case "paragraph":
      return <p key={index}>{inlineNodes(block.inlines)}</p>;
    case "heading": {
      const Tag = headingTag(block.level);
      return <Tag key={index}>{inlineNodes(block.inlines)}</Tag>;
    }
    case "code":
      return (
        <pre key={index}>
          <code>{block.text}</code>
        </pre>
      );
    case "list":
      return <List key={index} block={block} />;
    case "table":
      return <Table key={index} block={block} />;
  }
}

/** Renders an agent's answer as React elements. Every input is treated as text or safe Markdown. */
export const AgentMarkdown = memo(function AgentMarkdown({ text }: { readonly text: string }): ReactNode {
  const blocks = parseMarkdown(text);
  if (blocks.length === 0) return null;
  return <div className="agent-markdown">{blocks.map((block, index) => blockNode(block, index))}</div>;
});
