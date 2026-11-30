import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {transformSync} from "rolldown/utils"
import * as mask from "../../../platform/ui/field/field-input/string-input-mask.ts"

function check$() {
    // Execute the real component handlers with deterministic hook/element boundaries.
    const refs$ = [], effects$ = []
    let hook$ = 0, text$ = "(212) 555-0199", draft$ = false, rejected$ = 0, readonly$ = false, disabled$ = false, props$
    const element$ = {value:text$,selectionStart:0,selectionEnd:0,setSelectionRange(start$,end$){this.selectionStart=start$;this.selectionEnd=end$}}
    const context$ = {exports:{}, document:{activeElement:element$}, ...mask,
        element$: (_tag$,props$) => props$,
        useRef: initial$ => refs$[hook$++] ?? (refs$[hook$-1]={current:initial$}),
        useLayoutEffect: effect$ => effects$.push(effect$)}
    const source$ = fs.readFileSync("src/platform/ui/field/field-input/masked-input.tsx","utf8")
    const compiled$=transformSync("masked-input.tsx",source$.replace(/^import .*$/gm,"").replace(/^export /gm,""),{jsx:{runtime:"classic",pragma:"element$"}})
    assert.deepEqual(compiled$.errors,[])
    vm.runInNewContext(compiled$.code+"\nexports.MaskedInput=MaskedInput",context$)
    function render$() {
        hook$=0
        props$=context$.exports.MaskedInput({mask$:"(999) 999-9999",text$,draft$,input_ref$:()=>{},readOnly:readonly$,disabled:disabled$,
            on_change$: next$=>{text$=next$;draft$=true}, on_reject$:()=>{rejected$++;draft$=true}})
        element$.value=text$; props$.ref(element$)
        while(effects$.length) effects$.shift()()
    }
    function key$(key$, extra$={}) {
        props$.onKeyDown({key:key$,nativeEvent:{isComposing:false},preventDefault(){},stopPropagation(){},...extra$}); render$()
    }
    function paste$(value$) {
        props$.onPaste({preventDefault(){},clipboardData:{getData:()=>value$}});render$()
    }
    render$();element$.setSelectionRange(0,14);paste$("6465550123")
    assert.equal(text$,"(646) 555-0123")
    key$("z",{ctrlKey:true});assert.equal(text$,"(212) 555-0199")
    key$("y",{ctrlKey:true});assert.equal(text$,"(646) 555-0123")
    element$.setSelectionRange(6,9);key$("9");assert.equal(text$,"(646) 901-23")
    key$("Escape") // Parent owns cancellation; component must not invent a domain write.
    const before$=text$;key$("x");assert.equal(text$,before$);assert.equal(rejected$,1)
    readonly$=true;render$();key$("5");paste$("4155550100");assert.equal(text$,before$)
    readonly$=false;disabled$=true;render$();key$("5");paste$("4155550100");assert.equal(text$,before$)
    disabled$=false;render$();element$.setSelectionRange(0,text$.length);paste$("2125550199")
    props$.onCompositionStart({currentTarget:element$});render$()
    element$.value="あ";props$.onChange({currentTarget:element$});render$()
    assert.equal(text$,"(212) 555-0199","Invalid IME text cannot enter the controlled draft")
    const rejectedDuring$=rejected$;props$.onCompositionEnd({currentTarget:element$});render$()
    assert.equal(rejected$,rejectedDuring$+1,"Composition end retains rejection rather than accepting the old value")
    props$.onCompositionStart({currentTarget:element$});render$()
    element$.value="4155550100";props$.onChange({currentTarget:element$});render$()
    props$.onCompositionEnd({currentTarget:element$});render$();assert.equal(text$,"(415) 555-0100")
    draft$=false;render$();key$("z",{ctrlKey:true});assert.equal(text$,"(415) 555-0100","Committed external value resets transient history")
    console.log("PASS actual MaskedInput handlers: paste, undo/redo, selection, invalid-position refusal, readonly/disabled, composition rejection/acceptance and history reset")
}
check$()
