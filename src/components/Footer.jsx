import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Send, Youtube, MessageCircle, Mail, Phone, Facebook, Link2 } from "lucide-react"
import { doc, getDoc } from "firebase/firestore"
import { db } from "../lib/firebase"
import { useSiteFeatures } from "../lib/siteFeatures"
import {
  DEFAULT_FOOTER,
  FOOTER_DOC,
  footerHref,
  normalizeFooter,
  readCachedFooter,
  writeCachedFooter,
} from "../lib/footerSettings"
import { isRichHtml, sanitizeRichText } from "../lib/richText"

const ICONS = {
  email: Mail,
  phone: Phone,
  telegram: Send,
  whatsapp: MessageCircle,
  youtube: Youtube,
  facebook: Facebook,
  link: Link2,
}

function FooterLink({ link }) {
  const Icon = ICONS[link.type] || Link2
  const href = footerHref(link)
  const external = /^https?:/i.test(href)
  const content = (
    <>
      <Icon className="w-4 h-4 shrink-0" />
      <span className="break-all">{link.label || link.url}</span>
    </>
  )
  const className = "text-muted-foreground hover:text-primary transition-colors text-sm flex items-center gap-2"
  if (!href) return <span className={className}>{content}</span>
  return (
    <a href={href} className={className} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {content}
    </a>
  )
}

export default function Footer() {
  const [footer, setFooter] = useState(() => readCachedFooter() || DEFAULT_FOOTER)
  const features = useSiteFeatures()

  useEffect(() => {
    let active = true
    getDoc(doc(db, ...FOOTER_DOC))
      .then((snapshot) => {
        if (!active || !snapshot.exists()) return
        const next = normalizeFooter(snapshot.data())
        setFooter(next)
        writeCachedFooter(next)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  return (
    <footer className="bg-card border-t border-border mt-auto">
      <div className="container mx-auto px-4 pt-8 pb-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-6 md:gap-8">
          {/* Brand */}
          <div className="col-span-2 md:col-span-1">
            {isRichHtml(footer.brandName) ? (
              <div
                className="text-xl font-bold mb-2 break-words"
                dangerouslySetInnerHTML={{ __html: sanitizeRichText(footer.brandName) }}
              />
            ) : (
              <h3 className="text-xl font-bold bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent mb-2">
                {footer.brandName}
              </h3>
            )}
            {footer.tagline && (
              <div
                className="text-muted-foreground text-sm break-words"
                dangerouslySetInnerHTML={{ __html: sanitizeRichText(footer.tagline) }}
              />
            )}
          </div>

          {/* Quick Links */}
          <div>
            <h4 className="font-semibold mb-3">Quick Links</h4>
            <div className="flex flex-col gap-2">
              <Link to="/" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                Home
              </Link>
              <Link to="/courses" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                Courses
              </Link>
              {features.communityEnabled && (
                <Link to="/community" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                  Community
                </Link>
              )}
              {features.announcementsEnabled && (
                <Link to="/announcements" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                  Announcements
                </Link>
              )}
              <Link to="/tutorial-videos" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                Tutorial Videos
              </Link>
              {features.problemBoxEnabled && (
                <Link to="/problem-box" className="text-muted-foreground hover:text-primary transition-colors text-sm">
                  Problem Box
                </Link>
              )}
            </div>
          </div>

          {/* Contact */}
          {footer.contacts.length > 0 && (
            <div>
              <h4 className="font-semibold mb-3">Contact</h4>
              <div className="flex flex-col gap-2">
                {footer.contacts.map((link, index) => (
                  <FooterLink key={`${link.url}-${index}`} link={link} />
                ))}
              </div>
            </div>
          )}

          {/* Follow Us */}
          {footer.socials.length > 0 && (
            <div>
              <h4 className="font-semibold mb-3">Follow Us</h4>
              <div className="flex flex-col gap-2">
                {footer.socials.map((link, index) => (
                  <FooterLink key={`${link.url}-${index}`} link={link} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="py-4 border-t border-border text-center text-muted-foreground text-sm space-y-0.5">
        {footer.copyright && <p className="whitespace-pre-line">{footer.copyright}</p>}
        <p>
          Developed by: <a href="https://t.me/hermanoMayorBot">Hermano Mayor</a>
        </p>
      </div>
    </footer>
  )
}
