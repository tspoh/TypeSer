import type {IconifyIcon} from "@iconify/types"
import accountGroupOutline from "@iconify-icons/mdi/account-group-outline"
import bankOutline from "@iconify-icons/mdi/bank-outline"
import bookOpenOutline from "@iconify-icons/mdi/book-open-outline"
import calendarMonthOutline from "@iconify-icons/mdi/calendar-month-outline"
import cartOutline from "@iconify-icons/mdi/cart-outline"
import cashRegister from "@iconify-icons/mdi/cash-register"
import chartLine from "@iconify-icons/mdi/chart-line"
import chartPie from "@iconify-icons/mdi/chart-pie"
import chefHat from "@iconify-icons/mdi/chef-hat"
import clipboardListOutline from "@iconify-icons/mdi/clipboard-list-outline"
import cogOutline from "@iconify-icons/mdi/cog-outline"
import databaseOutline from "@iconify-icons/mdi/database-outline"
import factory from "@iconify-icons/mdi/factory"
import fileDocumentOutline from "@iconify-icons/mdi/file-document-outline"
import folderOutline from "@iconify-icons/mdi/folder-outline"
import officeBuildingOutline from "@iconify-icons/mdi/office-building-outline"
import storefrontOutline from "@iconify-icons/mdi/storefront-outline"
import truckOutline from "@iconify-icons/mdi/truck-outline"
import walletOutline from "@iconify-icons/mdi/wallet-outline"
import warehouse from "@iconify-icons/mdi/warehouse"

// Persist only the MDI name. The configurator and generated sites share the same offline icons.
export function subsystemPictures$(): Readonly<Record<string, IconifyIcon>> {
    return {
        "account-group-outline": accountGroupOutline,
        "bank-outline": bankOutline,
        "book-open-outline": bookOpenOutline,
        "calendar-month-outline": calendarMonthOutline,
        "cart-outline": cartOutline,
        "cash-register": cashRegister,
        "chart-line": chartLine,
        "chart-pie": chartPie,
        "chef-hat": chefHat,
        "clipboard-list-outline": clipboardListOutline,
        "cog-outline": cogOutline,
        "database-outline": databaseOutline,
        factory,
        "file-document-outline": fileDocumentOutline,
        "folder-outline": folderOutline,
        "office-building-outline": officeBuildingOutline,
        "storefront-outline": storefrontOutline,
        "truck-outline": truckOutline,
        "wallet-outline": walletOutline,
        warehouse,
    }
}

export function subsystemPicture$(name$: string): IconifyIcon | undefined {
    if (!name$) return undefined
    const pictures$ = subsystemPictures$()
    return Object.hasOwn(pictures$, name$) ? pictures$[name$] : undefined
}
