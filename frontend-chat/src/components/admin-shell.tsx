"use client";
import { useCallback, useId, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import type { AccessibleShop, StaffIdentity, ShopAccess } from "@/lib/api/identity";
import { errorMessage } from "@/lib/api/client";
import { useAdminAccess } from "./admin-access-provider";
import { useFeedback } from "./feedback-provider";
import { AdminNavigation, adminDestinations } from "./admin/navigation";
import { NavigationDrawer } from "./admin/navigation-drawer";
import { BottomNavigation } from "./admin/bottom-navigation";
import { SetupGuide } from "./admin/setup-guide";
import styles from "./admin-shell.module.css";

export function AdminShell({
  children,
  shop,
  identity,
  access,
}: {
  children: React.ReactNode;
  shop: AccessibleShop;
  identity: StaffIdentity;
  access: ShopAccess;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, logout } = useAdminAccess();
  const canSwitchShop = state.status === "ready" && state.shops.length > 1;
  const { notify } = useFeedback();
  const [open, setOpen] = useState(false);
  const drawerId = useId();
  const contentId = useId();
  const closeMenu = useCallback(() => setOpen(false), []);
  const section =
    adminDestinations(shop.slug, access.role).find((item) => item.href === pathname)?.label ??
    "Painel";
  return (
    <div className={styles.layout}>
      <a href={"#" + contentId} className={styles.skipLink}>
        Ir para o conteúdo
      </a>
      <aside className={styles.desktopSidebar} aria-label="Navegação do painel">
        <AdminNavigation
          shop={shop}
          identity={identity}
          access={access}
          pathname={pathname}
          canSwitchShop={canSwitchShop}
        />
      </aside>
      <NavigationDrawer open={open} onClose={closeMenu} id={drawerId}>
        <AdminNavigation
          shop={shop}
          identity={identity}
          access={access}
          pathname={pathname}
          canSwitchShop={canSwitchShop}
          onNavigate={closeMenu}
        />
      </NavigationDrawer>
      <div className={styles.workspace}>
        <header className={styles.topbar + " topbar"}>
          <div className={styles.location}>
            <div>
              <strong>{shop.name}</strong>
              <span>{section}</span>
            </div>
          </div>
          <div className={styles.account}>
            <span className={styles.role}>
              {access.role === "owner" ? "Proprietário" : "Barbeiro"}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Sair da conta"
              onClick={async () => {
                try {
                  await logout();
                  router.replace("/login");
                } catch (error) {
                  notify(errorMessage(error), { tone: "error" });
                }
              }}
            >
              <LogOut size={20} aria-hidden="true" />
            </button>
          </div>
        </header>
        <main id={contentId} tabIndex={-1} className={styles.main}>
          {access.role === "owner" && (
            <SetupGuide
              slug={shop.slug}
              shopID={shop.shop_id}
              userID={identity.user_id}
              pathname={pathname}
            />
          )}
          {children}
        </main>
        <footer className={styles.footer}>
          <span>{shop.name}</span>
          <span>Na Regua</span>
        </footer>
      </div>
      <BottomNavigation
        slug={shop.slug}
        role={access.role}
        pathname={pathname}
        menuId={drawerId}
        menuOpen={open}
        onOpenMenu={() => setOpen(true)}
      />
    </div>
  );
}
