import type {ButtonHTMLAttributes, Dispatch, SetStateAction} from "react"
import {useLayoutEffect, useRef} from "react"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import {type MenuVisualProps, useCorpSubMenu} from "src/platform/ui/common/useCorpSubMenu"
import type {UiMenuInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction"
import type {RefObject} from "react"

export type CorpSubMenuProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"|"title"> & MenuVisualProps & {
    setHeightCallback$?: Dispatch<SetStateAction<number>>
    interaction_ref_$?: RefObject<UiMenuInteraction$ | null>
}

export function CorpSubMenu(this: RuntimeItem<CorpSubMenuProps>|void, {setHeightCallback$, interaction_ref_$, children, ...props}: CorpSubMenuProps) {
    const ownRef = useRef<HTMLButtonElement|null>(null)
    const {show$, children$, dropdown$, buttonProps$, title} = useCorpSubMenu(props, children, ownRef, interaction_ref_$)
    useLayoutEffect(() => {
        const button = ownRef.current
        if (!button || !setHeightCallback$) return
        const update = () => setHeightCallback$(button.getBoundingClientRect().height)
        update()
        const observer = new ResizeObserver(update)
        observer.observe(button)
        return () => observer.disconnect()
    }, [setHeightCallback$])
    if (!show$) return null
    return <><button {...buttonProps$} title={title}>{children$}</button>{dropdown$}</>
}
