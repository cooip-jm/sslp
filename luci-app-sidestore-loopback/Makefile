include $(TOPDIR)/rules.mk

LUCI_NAME:=luci-app-sidestore-loopback
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

LUCI_TITLE:=LuCI support for SideStore Loopback
LUCI_DESCRIPTION:=Reflect SideStore loopback packets with nftables and view sampled activity records.
LUCI_DEPENDS:=+luci-base +firewall4 +nftables +kmod-nft-nat
LUCI_PKGARCH:=all
LUCI_URL:=https://github.com/cooip-jm/sslp
LUCI_MAINTAINER:=cooip-jm

# Keep the main package independent of a particular router architecture.

define Package/luci-app-sidestore-loopback/conffiles
/etc/config/sidestore_loopback
endef

define Package/luci-app-sidestore-loopback/postinst
[ -z "$${IPKG_INSTROOT}" ] && [ -z "$${APK_INSTROOT}" ] || exit 0
if [ -f /etc/uci-defaults/99-sidestore-loopback ]; then
	/bin/sh /etc/uci-defaults/99-sidestore-loopback && rm -f /etc/uci-defaults/99-sidestore-loopback
fi
rm -f /tmp/luci-indexcache.*
rm -rf /tmp/luci-modulecache/
/etc/init.d/rpcd reload 2>/dev/null || true
/etc/init.d/sidestore-loopback enable
/etc/init.d/sidestore-loopback start
exit 0
endef

define Package/luci-app-sidestore-loopback/prerm
[ -z "$${IPKG_INSTROOT}" ] && [ -z "$${APK_INSTROOT}" ] || exit 0
/etc/init.d/sidestore-loopback stop 2>/dev/null || true
/etc/init.d/sidestore-loopback disable 2>/dev/null || true
rm -f /tmp/luci-indexcache.*
exit 0
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
