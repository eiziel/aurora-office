export async function docxToHtml(file) {
  const mammoth = (await import('mammoth')).default;
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  return value;
}

const HEADINGS = { H1: 'HEADING_1', H2: 'HEADING_2', H3: 'HEADING_3' };
const ALIGN = { center: 'CENTER', right: 'RIGHT', justify: 'JUSTIFIED', left: 'LEFT' };

export async function htmlToDocxBlob(root) {
  const d = await import('docx');

  function runsOf(node, fmt = {}) {
    const runs = [];
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent) runs.push(new d.TextRun({ text: child.textContent, ...fmt }));
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = child.tagName;
      if (tag === 'BR') {
        runs.push(new d.TextRun({ text: '', break: 1 }));
        return;
      }
      const next = { ...fmt };
      if (tag === 'B' || tag === 'STRONG' || child.style.fontWeight === 'bold') next.bold = true;
      if (tag === 'I' || tag === 'EM' || child.style.fontStyle === 'italic') next.italics = true;
      if (tag === 'U') next.underline = {};
      if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.strike = true;
      runs.push(...runsOf(child, next));
    });
    return runs;
  }

  function paragraph(el, extra = {}) {
    const align = ALIGN[el.style?.textAlign || el.getAttribute?.('align') || ''];
    return new d.Paragraph({
      children: runsOf(el),
      heading: HEADINGS[el.tagName] ? d.HeadingLevel[HEADINGS[el.tagName]] : undefined,
      alignment: align ? d.AlignmentType[align] : undefined,
      ...extra,
    });
  }

  function blocks(container) {
    const out = [];
    let loose = null;
    const flush = () => {
      if (loose) out.push(paragraph(loose));
      loose = null;
    };
    container.childNodes.forEach((node) => {
      const tag = node.nodeType === Node.ELEMENT_NODE ? node.tagName : null;
      if (!tag || tag === 'B' || tag === 'I' || tag === 'U' || tag === 'SPAN' || tag === 'STRONG' || tag === 'EM' || tag === 'A' || tag === 'BR' || tag === 'S' || tag === 'STRIKE') {
        loose ??= document.createElement('p');
        loose.appendChild(node.cloneNode(true));
        return;
      }
      flush();
      if (tag === 'UL' || tag === 'OL') {
        node.querySelectorAll(':scope > li').forEach((li) =>
          out.push(
            paragraph(li, tag === 'UL' ? { bullet: { level: 0 } } : { numbering: { reference: 'numbered', level: 0 } })
          )
        );
      } else if (tag === 'TABLE') {
        const rows = [...node.querySelectorAll('tr')].map(
          (tr) =>
            new d.TableRow({
              children: [...tr.children].map((cell) => new d.TableCell({ children: [paragraph(cell)] })),
            })
        );
        if (rows.length) out.push(new d.Table({ rows, width: { size: 100, type: d.WidthType.PERCENTAGE } }));
      } else if (tag === 'DIV' && node.querySelector('p,div,h1,h2,h3,ul,ol,table')) {
        out.push(...blocks(node));
      } else {
        out.push(paragraph(node));
      }
    });
    flush();
    return out;
  }

  const doc = new d.Document({
    numbering: {
      config: [
        {
          reference: 'numbered',
          levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', alignment: d.AlignmentType.START }],
        },
      ],
    },
    sections: [{ children: blocks(root) }],
  });
  return d.Packer.toBlob(doc);
}
