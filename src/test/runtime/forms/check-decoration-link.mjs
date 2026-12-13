import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

async function check$() {
    // Preserve complete actual functions/classes; replace only JSX syntax with a tiny element factory.
    const lowerJsx$ = source$ => {
        const tree$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
        const replacements$ = []
        const walk$ = node$ => {
            if (!node$ || typeof node$ !== "object") return
            if (node$.type === "ImportDeclaration" || node$.type === "ExportNamedDeclaration" && node$.source) {
                replacements$.push({start$: node$.start, end$: node$.end, value$: ""})
                return
            }
            if (node$.type === "JSXElement") {
                const open$ = node$.openingElement, name$ = open$.name.name
                const attributes$ = open$.attributes.map(attribute$ => {
                    if (attribute$.type === "JSXSpreadAttribute") return `...(${source$.slice(attribute$.argument.start, attribute$.argument.end)})`
                    const value$ = attribute$.value
                    return `${JSON.stringify(attribute$.name.name)}: ${!value$ ? "true" : value$.type === "JSXExpressionContainer"
                        ? source$.slice(value$.expression.start, value$.expression.end) : JSON.stringify(value$.value)}`
                })
                const children$ = node$.children.filter(child$ => child$.type === "JSXExpressionContainer")
                    .map(child$ => source$.slice(child$.expression.start, child$.expression.end))
                replacements$.push({start$: node$.start, end$: node$.end, value$: `jsx$(${/^[a-z]/.test(name$) ? JSON.stringify(name$) : name$}, {${attributes$.join(",")}}${children$.map(child$ => `, ${child$}`).join("")})`})
                return
            }
            for (const value$ of Object.values(node$)) {
                if (Array.isArray(value$)) value$.forEach(walk$)
                else if (value$ && typeof value$ === "object") walk$(value$)
            }
        }
        walk$(tree$)
        for (const replacement$ of replacements$.sort((a$, b$) => b$.start$ - a$.start$))
            source$ = source$.slice(0, replacement$.start$) + replacement$.value$ + source$.slice(replacement$.end$)
        return source$.replace(/^export /gm, "")
    }
    const files$ = ["src/platform/auth/requested-user.ts", "src/platform/ui/common/Link.tsx",
        "src/platform/ui/field/decoration/DecorationJSX.tsx", "src/platform/ui/field/decoration/Decoration.tsx"]
    const source$ = files$.map(path$ => lowerJsx$(fs.readFileSync(path$, "utf8"))).join("\n")
    const store$ = Symbol(), context$ = {URL, URLSearchParams, Set, STORE_PATH: store$, exports: {},
        // This fixture renders before a DOM commit; native target registration is covered by check-ui-intent.
        useRef: current => ({current}), useCallback: callback => callback, useLayoutEffect: effect => effect(),
        registerType: () => ({}), sys_ui_f_decoration: class {},
        window: {location: {href: "http://localhost:5111/source?token=1&by_user=alice@localhost&row=old&open=1&tour=engineering#old", origin: "http://localhost:5111"}},
        jsx$: (type$, props$, ...children$) => ({type$: type$, props$: {...props$, ...(children$.length ? {children: children$[0]} : {})}}),
    }
    vm.runInNewContext(stripTypeScriptTypes(`${source$}\nexports.Decoration = Decoration; exports.Link$ = Link$;`), context$)
    const routes$ = [], item$ = new context$.exports.Decoration()
    item$[store$] = {link$: "/destination?own=2#top", onNavigate$: route$ => routes$.push(route$)}
    item$.class_name$ = "probe"
    item$.title$ = "Destination"; item$.tooltip$ = "Go to destination"
    const render$ = () => {
        let element$ = item$.render$()
        while (element$ && typeof element$.type$ === "function") element$ = element$.type$(element$.props$)
        return element$
    }
    const click$ = (props$ = {}, anchor$ = render$()) => {
        const event$ = {button: 0, defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
            preventDefault() { this.defaultPrevented = true }, stopPropagation() {}, ...props$}
        anchor$.props$.onClick?.(event$)
        return event$
    }
    const link$ = render$()
    assert.equal(link$.type$, "a"); assert.equal(link$.props$.children, "Destination")
    assert.equal(link$.props$.className, "probe"); assert.equal(link$.props$.title, "Go to destination")
    const href$ = new URL(link$.props$.href, context$.window.location.href)
    assert.equal(href$.searchParams.get("token"), "1"); assert.equal(href$.searchParams.get("by_user"), "alice@localhost")
    assert.equal(href$.searchParams.get("tour"), "engineering"); assert.equal(href$.searchParams.get("own"), "2")
    assert.equal(href$.searchParams.has("row"), false); assert.equal(href$.searchParams.has("open"), false); assert.equal(href$.hash, "#top")
    assert.equal(click$().defaultPrevented, true); assert.equal(routes$.length, 1)
    assert.equal(routes$[0], link$.props$.href)
    for (const event$ of [{button: 1}, {ctrlKey: true}, {metaKey: true}, {shiftKey: true}, {altKey: true}, {defaultPrevented: true}])
        assert.equal(click$(event$).defaultPrevented, event$.defaultPrevented ?? false)
    assert.equal(routes$.length, 1, "Modified and already prevented clicks remain native")
    for (const overrides$ of [{target$: "_blank"}, {target$: "named-window"}, {download$: "probe.txt"}, {download$: true},
        {download$: ""}, {link$: "https://example.com/path"}, {link$: "//example.com/path"},
        {link$: "/destination?by_user=bob@localhost"}, {link$: "/destination?by_user="}]) {
        const before$ = {...item$[store$]}; Object.assign(item$[store$], overrides$)
        assert.equal(click$().defaultPrevented, false); assert.equal(routes$.length, 1)
        item$[store$] = before$
    }
    let clicks$ = 0
    item$[store$].onClick$ = event$ => { clicks$++; event$.preventDefault() }
    assert.equal(click$().defaultPrevented, true); assert.equal(clicks$, 1); assert.equal(routes$.length, 1)
    delete item$[store$].onClick$
    item$[store$].target$ = "_self"; item$[store$].download$ = false
    assert.equal(click$().defaultPrevented, true); assert.equal(routes$.length, 2)
    delete item$[store$].onNavigate$
    assert.equal(render$().props$.href, "/destination?own=2#top", "Without callback preserve the exact legacy href")
    assert.equal(click$().defaultPrevented, false); assert.equal(routes$.length, 2)
    item$[store$].link$ = ""; item$[store$].onClick$ = () => clicks$++
    assert.equal(render$().props$["aria-disabled"], true); click$(); assert.equal(clicks$, 2)
    delete item$[store$].onClick$; assert.equal(render$().type$, "span")
    item$.visible$ = false; assert.equal(render$(), null)
    for (const [source$, to$, expected$] of [
        ["/source?token=1&new", "/destination", "/destination"],
        ["/source?token=1&new=1&filter=old#section", "/source", "/source"],
        ["/source?token=1&row=old&open&tab=2&by_user=alice@localhost", "/destination", "/destination?by_user=alice@localhost"],
    ]) {
        context$.window.location.href = new URL(source$, context$.window.location.origin).href
        const navigated$ = []
        const menu$ = context$.exports.Link$({to$, inherit_query$: false, onNavigate$: route$ => navigated$.push(route$)})
        assert.equal(menu$.props$.href, expected$)
        assert.equal(click$({ctrlKey: true}, menu$).defaultPrevented, false)
        assert.equal(click$({}, menu$).defaultPrevented, true)
        assert.deepEqual(navigated$, [expected$])
    }
    // Materialize the actual navigation anchor, then change the route-owned editor without remounting it.
    {
        const source = fs.readFileSync("src/platform/runtime/app-manager.tsx","utf8")
        const part = (start,end) => {
            const from = source.indexOf(start), to = source.indexOf(end,from)
            assert.ok(from >= 0 && to > from,start)
            return source.slice(from,to)
        }
        let commit, target, accepted = false, closeCalls = 0, transition
        const card = {
            layout_states_$:{visible$:true},
            request_close_$:async (_,options)=>{
                closeCalls++
                assert.equal(options.confirm_choice_draft$,true)
                return accepted
            },
        }
        const owner = {layout_states_$:{workspace_active$:true}, row_state_$:{new_object$:true,object_form$:card}}
        const setup = part("async function closeRouteObject$(", "async function runLongOperation$") +
            part("const closingChoiceForm$ =", "const navigateMenu$ =") +
            "exports.menu$ = " + part("<Link$ className={styles.navigationLink}", "</Link$>") + "</Link$>\nexports.close$ = closeRouteObject$"
        Object.assign(context$, {
            form:{}, styles:{}, link$:"/destination", content$:"Destination", rowRoute$:()=>"/source",
            managedForms:()=>[owner], navigateMenu$:route=>{transition=context$.exports.close$({},route)},
            useLayoutEffect:effect=>{commit=effect}, registerNativeUiTarget$:(_,entry)=>{target=entry},
        })
        context$.window.location.href = "http://localhost:5111/source?new"
        vm.runInNewContext(stripTypeScriptTypes(lowerJsx$(setup)), context$)
        const menu = context$.exports.menu$, anchor = menu.type$(menu.props$)
        anchor.props$.ref({})
        commit()
        const pointer = {button:0,defaultPrevented:false,preventDefault(){this.defaultPrevented=true}}
        anchor.props$.onPointerDown(pointer)
        assert.equal(pointer.defaultPrevented,false)
        assert.equal(target.close_form$,false)
        card.layout_states_$.active_item$ = {choice_draft_$:()=>({})}
        anchor.props$.onPointerDown(pointer)
        assert.equal(pointer.defaultPrevented,true)
        assert.equal(target.form$,card)
        assert.equal(target.close_form$,true)
        for (const [state,field,flag] of [[card.layout_states_$,"blocked$",true],[card.layout_states_$,"visible$",false],
            [owner.layout_states_$,"workspace_active$",false]]) {
            const old = state[field]
            state[field]=flag
            assert.equal(target.form$,undefined,field)
            state[field]=old
        }
        assert.equal(click$({ctrlKey:true},anchor).defaultPrevented,false)
        assert.equal(await context$.exports.close$({},"/source?new"),true)
        assert.equal(closeCalls,0)
        for (accepted of [false,true]) {
            assert.equal(click$({},anchor).defaultPrevented,true)
            assert.equal(await transition,accepted)
            assert.equal(owner.row_state_$.navigating_object$,false)
        }
        assert.equal(closeCalls,2)
    }
    console.log("PASS actual materialized Decoration/Link/requested-user: one router callback, context, modified/external/download/target/identity guards, onClick veto and exact legacy fallback")
}
await check$()
