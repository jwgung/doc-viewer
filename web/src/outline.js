// 목차: 렌더러가 준 항목을 아래에서 올라오는 목록 시트로 보이고(휴대전화), 누르면 그곳으로 간다.
// 데스크톱 셸에서는 문서 왼쪽에 붙는 칸(openOutlinePanel)으로 보인다: 누른 뒤에도 남아 있고 지금 쪽의 항목을 표시한다.
// 항목: { title, level(0부터), page?(1부터, 쪽 있는 문서), go() }
import { t } from './strings.js';

export function openOutline(items) {
  document.querySelector('.sheet-backdrop')?.remove();
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = '<div class="sheet outline-sheet" role="dialog"><h2></h2><ol class="outline-list"></ol></div>';
  backdrop.querySelector('h2').textContent = t.outlineTitle;
  const list = backdrop.querySelector('ol');
  const close = () => backdrop.remove();
  if (!items.length) {
    const empty = document.createElement('li');
    empty.className = 'outline-empty';
    empty.textContent = t.outlineEmpty;
    list.appendChild(empty);
  }
  for (const item of items) {
    const li = document.createElement('li');
    const button = itemButton(item);
    button.addEventListener('click', () => {
      close();
      item.go();
    });
    li.appendChild(button);
    list.appendChild(li);
  }
  backdrop.addEventListener('click', (event) => event.target === backdrop && close());
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));
}

/** 목차 항목 단추 하나(시트와 칸이 같이 쓴다) */
function itemButton(item) {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.paddingLeft = `${12 + Math.min(item.level, 5) * 16}px`;
  const title = document.createElement('span');
  title.textContent = item.title;
  button.appendChild(title);
  if (item.page) {
    const page = document.createElement('span');
    page.className = 'outline-page';
    page.textContent = String(item.page);
    button.appendChild(page);
  }
  return button;
}

/**
 * 데스크톱: 문서 왼쪽에 붙는 목차 칸. 문서 자리는 그만큼 오른쪽으로 비킨다(body.outline-docked).
 * setCurrent(쪽, 0부터)로 지금 쪽이 속한 항목(그 쪽이나 앞쪽에서 시작하는 마지막 항목)을 표시한다.
 * onClose는 닫기 단추를 눌렀을 때 부른다. 칸을 걷는 것은 부른 쪽이 close()로 한다.
 */
export function openOutlinePanel(items, { current = 0, onClose }) {
  const panel = document.createElement('aside');
  panel.className = 'outline-panel';
  panel.setAttribute('aria-label', t.outlineTitle);
  panel.innerHTML = '<div class="outline-panel-head"><h2></h2><button type="button" class="outline-panel-close"></button></div><ol class="outline-list"></ol>';
  panel.querySelector('h2').textContent = t.outlineTitle;
  const closeButton = panel.querySelector('.outline-panel-close');
  closeButton.setAttribute('aria-label', t.outlineClose);
  closeButton.title = t.outlineClose;
  closeButton.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>';
  const list = panel.querySelector('ol');
  if (!items.length) {
    const empty = document.createElement('li');
    empty.className = 'outline-empty';
    empty.textContent = t.outlineEmpty;
    list.appendChild(empty);
  }
  const buttons = items.map((item) => {
    const li = document.createElement('li');
    const button = itemButton(item);
    button.addEventListener('click', () => item.go());
    li.appendChild(button);
    list.appendChild(li);
    return button;
  });
  function setCurrent(page) {
    let at = -1;
    items.forEach((item, i) => {
      if (item.page && item.page - 1 <= page) at = i;
    });
    buttons.forEach((button, i) => button.classList.toggle('current', i === at));
    buttons[at]?.scrollIntoView({ block: 'nearest' });
  }
  function close() {
    panel.remove();
    document.body.classList.remove('outline-docked');
  }
  closeButton.addEventListener('click', onClose);
  document.body.appendChild(panel);
  document.body.classList.add('outline-docked');
  setCurrent(current);
  return { setCurrent, close };
}

/** 쪽 없는 문서(마크다운·doc·최후 대안 등): 그려진 제목(h1~h4)으로 목차를 만든다. */
export function headingOutline(container) {
  return [...container.querySelectorAll('h1, h2, h3, h4')]
    .filter((el) => el.textContent.trim())
    .map((el) => ({
      title: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 120),
      level: Number(el.tagName[1]) - 1,
      go: () => el.scrollIntoView({ block: 'start' }),
    }));
}
