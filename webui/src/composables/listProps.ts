/**
 * VSelect 默认从内置浮动标签取 listbox 的名称。独立在上方或侧面渲染标题时，
 * 也为传送到 body 下的候选列表提供名称。VList 将 ARIA 属性透传至根元素。
 */
export function choiceList(label: string) {
    return {class: 'ani-choice-list', 'aria-label': label}
}
