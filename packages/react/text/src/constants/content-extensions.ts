import { DocumentImageView } from '../components/document/asset-resolver';
import {
  Mark,
  Node,
  mergeAttributes,
  ReactNodeViewRenderer,
} from '@tiptap/react';

// These persisted formats also need a schema when there is no formatting button.
export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.style.backgroundColor || null,
        renderHTML: ({ color }) =>
          color ? { style: `background-color: ${color}` } : {},
      },
    };
  },
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', HTMLAttributes, 0],
});

export const Superscript = Mark.create({
  name: 'superscript',
  parseHTML: () => [{ tag: 'sup' }],
  renderHTML: () => ['sup', 0],
});

export const Subscript = Mark.create({
  name: 'subscript',
  parseHTML: () => [{ tag: 'sub' }],
  renderHTML: () => ['sub', 0],
});

export const TaskList = Node.create({
  name: 'taskList',
  group: 'block list',
  content: 'taskItem+',
  parseHTML: () => [{ tag: 'ul[data-type="taskList"]', priority: 51 }],
  renderHTML: ({ HTMLAttributes }) => [
    'ul',
    mergeAttributes(HTMLAttributes, { 'data-type': 'taskList' }),
    0,
  ],
});

export const TaskItem = Node.create({
  name: 'taskItem',
  content: 'paragraph block*',
  defining: true,
  addAttributes() {
    return {
      checked: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-checked') === 'true',
        renderHTML: (attrs) => ({
          'data-checked': attrs['checked'] ? 'true' : 'false',
        }),
      },
    };
  },
  parseHTML: () => [{ tag: 'li[data-type="taskItem"]', priority: 51 }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'li',
    mergeAttributes(HTMLAttributes, {
      'data-type': 'taskItem',
      'data-checked': node.attrs['checked'] ? 'true' : 'false',
    }),
    [
      'label',
      { contenteditable: 'false' },
      [
        'input',
        {
          type: 'checkbox',
          ...(node.attrs['checked'] ? { checked: 'checked' } : {}),
        },
      ],
    ],
    ['div', 0],
  ],
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
    };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('li');
      dom.dataset['type'] = 'taskItem';
      dom.dataset['checked'] = node.attrs['checked'] ? 'true' : 'false';
      const label = document.createElement('label');
      label.contentEditable = 'false';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = Boolean(node.attrs['checked']);
      checkbox.disabled = !editor.isEditable;
      checkbox.addEventListener('change', () => {
        if (!editor.isEditable) {
          checkbox.checked = Boolean(node.attrs['checked']);
          return;
        }
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos !== 'number') return;
        const current = editor.state.doc.nodeAt(pos);
        if (!current) return;
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, {
            ...current.attrs,
            checked: checkbox.checked,
          }),
        );
      });
      label.append(checkbox);
      const contentDOM = document.createElement('div');
      dom.append(label, contentDOM);
      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type.name !== 'taskItem') return false;
          dom.dataset['checked'] = updatedNode.attrs['checked']
            ? 'true'
            : 'false';
          checkbox.checked = Boolean(updatedNode.attrs['checked']);
          checkbox.disabled = !editor.isEditable;
          return true;
        },
      };
    };
  },
});

export const Image = Node.create({
  name: 'image',
  addNodeView() {
    return ReactNodeViewRenderer(DocumentImageView);
  },
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      width: { default: null },
      caption: { default: null },
      alt: { default: null },
      title: { default: null },
    };
  },
  parseHTML: () => [
    { tag: 'img[src]' },
    {
      tag: 'figure[data-document-image]',
      getAttrs: (element) => ({
        src: element.querySelector('img')?.getAttribute('src'),
        alt: element.querySelector('img')?.getAttribute('alt'),
        caption: element.querySelector('figcaption')?.textContent,
        width: element.querySelector('img')?.getAttribute('width'),
      }),
    },
  ],
  renderHTML: ({ HTMLAttributes }) => {
    const { caption, ...attrs } = HTMLAttributes;
    return caption
      ? [
          'figure',
          { 'data-document-image': '' },
          ['img', mergeAttributes(attrs)],
          ['figcaption', String(caption)],
        ]
      : ['img', mergeAttributes(attrs)];
  },
});
