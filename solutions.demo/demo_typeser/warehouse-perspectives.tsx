import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {applicationSiteUrl$, formApplicationContext$, type ApplicationContext$} from "src/platform/runtime/application-context"
import styles from "./warehouse-portal.module.css"

export function WarehousePerspectives({context}: {context: ApplicationContext$}) {
    const signedIn = !!context.init$.real_email && context.init$.real_email !== "<undefined>"
    const portal = applicationSiteUrl$(context,4,"www")
    const standard = applicationSiteUrl$(context,2,"www")
    const current = typeof window === "undefined" ? undefined : window.location.origin
    const link = (origin:string, site:number, name?:string) => {
        const url = new URL(site === 4 ? "/home" : "/sku-stock",origin)
        if (name) url.searchParams.set("by_user",name)
        return url.href
    }
    return <section className={styles.perspectives} aria-label="Warehouse perspectives">
        <h3>Compare warehouse access</h3>
        <p>{signedIn ? "Open the same inventory under a different account. PostgreSQL checks warehouse access on both sites." :
            "Public warehouses are open to everyone. Sign in to see how the West and East managers see different stock."}</p>
        {[[portal,4,"Warehouse Portal"],[standard,2,"Standard workspace"]].map(([origin,site,title]) => {
            if (typeof origin !== "string") return null
            const showLink = new URL(origin).origin !== current || context.init$.impersonated
            if (!showLink && !signedIn) return null
            return <div key={site} className={styles.links}>
                {showLink ? <a href={link(origin,Number(site))} target="_blank" rel="noopener">{title} ↗</a> : <strong>{title}</strong>}
                {signedIn && ["west","east"].map(side => <a key={side} href={link(origin,Number(site),"warehouse."+side+"@demo.typeser.com")} target="_blank" rel="noopener">
                    {side === "west" ? "West manager" : "East manager"} ↗</a>)}
            </div>
        })}
        {!signedIn && <button type="button" onClick={()=>context.authenticate_$()}>Sign in</button>}
    </section>
}

export function FormWarehousePerspectives({form}: {form: RuntimeForm<any>}) {
    const context = formApplicationContext$(form)
    return context ? <WarehousePerspectives context={context}/> : null
}
