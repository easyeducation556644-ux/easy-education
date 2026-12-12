import { ALL_COURSES, ADMIN_PERMISSION_KEYS, getAllowedCourseIds } from "./adminPermissions"

// A normal user can be given "all courses" by an admin. It lives in users/{uid}.courseAccess,
// a field students cannot write themselves, and also covers courses added later.
export const hasAllCoursesFlag = (userProfile) => userProfile?.courseAccess?.allCourses === true

// Staff accounts see every course they manage the classes of: a Full Admin sees all,
// a Custom Moderator with "Classes & PDF" sees all (or only the courses picked for that page).
const staffCanOpenCourse = (userProfile, courseId) => {
  if (userProfile?.role !== "admin") return false
  const allowed = getAllowedCourseIds(userProfile, ADMIN_PERMISSION_KEYS.CLASSES)
  if (allowed === null) return true
  return Array.isArray(allowed) && (allowed.includes(ALL_COURSES) || (courseId ? allowed.includes(courseId) : false))
}

// True when this account may open a course without buying or being enrolled in it.
export const canOpenAnyCourse = (userProfile, courseId) =>
  hasAllCoursesFlag(userProfile) || staffCanOpenCourse(userProfile, courseId)

// True when the account is open to every course (used by My Courses to list them all).
export const hasEveryCourse = (userProfile) =>
  hasAllCoursesFlag(userProfile) ||
  (userProfile?.role === "admin" && getAllowedCourseIds(userProfile, ADMIN_PERMISSION_KEYS.CLASSES) === null)
