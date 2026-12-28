// Optional browser fixture. Bundle in a temporary directory, never in the extension.
import {schema} from 'prosemirror-schema-basic'
import {EditorState} from 'prosemirror-state'
import {EditorView} from 'prosemirror-view'
window.setupEditor = lines => {
  const doc = schema.node('doc',null,lines.map(line =>
    schema.node('paragraph',null,line ? [schema.text(line)] : [])))
  window.view = new EditorView(document.querySelector('form'), {
    state:EditorState.create({doc}), attributes:{id:'prompt-textarea'}
  })
  window.readEditor = () => view.state.doc.content.content.map(node=>node.textContent).join('\n')
}
