import './styles/fonts.css';
import '../web-vendor/style.css';
// stack-alabaster: tokens first, then the dark values, then component CSS,
// then the app's own sheet (see src/styles/stack-alabaster/README.md).
import './styles/stack-alabaster/tokens.css';
import './styles/stack-alabaster/tokens-dark.css';
import './styles/stack-alabaster/button.css';
import './styles/stack-alabaster/icon-button.css';
import './styles/stack-alabaster/kbd.css';
import './styles/stack-alabaster/segmented-control.css';
import './styles/stack-alabaster/alert.css';
import './styles/stack-alabaster/toast.css';
import './styles/stack-alabaster/dialog.css';
import './styles/stack-alabaster/shell.css';
import './styles/humanize.css';
import './app.css';
import './styles/calm.css';
import './styles/stack-alabaster/dark-fixes.css';
import { render } from 'solid-js/web';
import App from './App';
import { initTheme } from './theme';
import { initTooltips } from './tooltip';
import { trackWindowShape } from './windowShape';
import { installEnterOnce } from './motion';

initTheme();
const detachTips = initTooltips();
trackWindowShape();
installEnterOnce();
if (import.meta.hot) import.meta.hot.dispose(() => detachTips());

const root = document.getElementById('root');
if (root) {
  // Drop the shell's boot placeholder (index.html is shell-owned); Solid
  // appends into the mount node instead of replacing it.
  root.replaceChildren();
  render(() => <App />, root);
}
