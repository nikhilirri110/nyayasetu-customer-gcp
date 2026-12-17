"use client"

import * as React from "react"

import {
  ChevronRight,
  ChevronsUpDown,
  LifeBuoy,
  LogOut,
  Moon,
  Settings2,
  Sun,
} from "lucide-react"
import { useTheme } from "next-themes"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { Switch } from "@/components/ui/switch"
import { useRouter } from "next/navigation"
import { authHelpers, auditLog, pb } from "@/lib/pocketbase"

export function NavUser({
  user,
}: {
  user: {
    name: string
    email: string
    avatar: string
  }
}) {
  const { isMobile, state } = useSidebar()
  const router = useRouter()
  const { theme, setTheme } = useTheme()
  const [menuOpen, setMenuOpen] = React.useState(false)

  const onLogout = async () => {
    // Get user info before logout
    const currentUser = pb.authStore.record;
    
    // Log logout (non-blocking)
    if (currentUser) {
      auditLog.log({
        action: 'logout',
        actorType: 'user',
        actorId: currentUser.id,
        actorName: currentUser.name || currentUser.fullName || currentUser.username || undefined,
        actorEmail: currentUser.email,
        status: 'success',
        severity: 'info',
        message: 'User logged out',
      });
    }
    
    authHelpers.logout()
    router.replace("/login")
  }

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark")
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              className="h-9 gap-2.5 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:justify-center"
            >
              <Avatar className="size-6 rounded-md shrink-0">
                <AvatarImage src={user.avatar} alt={user.name} />
                <AvatarFallback className="rounded-md text-[10px]">{user?.name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
              </Avatar>
              <span className="flex-1 truncate text-left font-normal group-data-[collapsible=icon]:hidden">
                {user.name || "User"}
              </span>
              {state !== "collapsed" && (
                <ChevronsUpDown className="ml-auto size-4 text-sidebar-foreground/50" />
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarImage src={user.avatar} alt={user.name} />
                  <AvatarFallback className="rounded-lg">{user?.name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name || "User"}</span>
                  <span className="truncate text-xs">{user.email || ""}</span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setMenuOpen(false); router.push("/dashboard/settings") }} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings2 className="h-4 w-4" />
                  <span>Settings</span>
                </div>
                <ChevronRight className="h-4 w-4 ml-auto text-muted-foreground" />
              </DropdownMenuItem>

              {/* Moved here from the sidebar footer, whose slot the
                  notifications panel now occupies. */}
              <DropdownMenuItem asChild className="flex items-center justify-between">
                <a href="mailto:support@councilgpt.com">
                  <div className="flex items-center gap-2">
                    <LifeBuoy className="h-4 w-4" />
                    <span>Support</span>
                  </div>
                </a>
              </DropdownMenuItem>

              <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {theme === "dark" ? (
                    <Moon className="h-4 w-4" />
                  ) : (
                    <Sun className="h-4 w-4" />
                  )}
                  <span>Dark Mode</span>
                </div>
                <Switch
                  checked={theme === "dark"}
                  onCheckedChange={toggleTheme}
                  className="ml-2"
                />
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {/* <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); router.push("/account") }}>
                <BadgeCheck />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); router.push("/billing") }}>
                <CreditCard />
                Billing
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); router.push("/notifications") }}>
                <Bell />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup> */}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={(e) => { e.preventDefault(); onLogout() }} className="cursor-pointer text-red-500 hover:text-red-500">
              <LogOut className="text-red-500" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
