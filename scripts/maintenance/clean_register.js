const fs = require('fs');

let content = fs.readFileSync('src/screens/auth/RegisterScreen.tsx', 'utf8');

// 1. Imports
content = content.replace(/import \{ createCategoryRequest, getPendingCategoryRequest \} from '\.\.\/\.\.\/admin\/services\/adminFirestore';\n/, '');

// 2. Interface
content = content.replace(/  companyCategory\?: string;\n/, '');

// 3. States
content = content.replace(/  const \[companyCategory, setCompanyCategory\] = useState\(''\);\n/, '');
content = content.replace(/  const \[categorySearch, setCategorySearch\] = useState\(''\);\n/, '');
content = content.replace(/  const \[categoryDropdownOpen, setCategoryDropdownOpen\] = useState\(false\);\n/, '');
content = content.replace(/  const categorySectionRef = useRef<View \| null>\(null\);\n/, '');

// 4. useEffect
content = content.replace(/  useEffect\(\(\) => \{\n    if \(!categoryDropdownOpen \|\| currentStep !== 1\) return;\n    const contentRef = scrollContentRef\.current;\n    const sectionRef = categorySectionRef\.current;\n    if \(!contentRef \|\| !sectionRef\) return;\n    const t = setTimeout\(\(\) => \{\n      if \(typeof sectionRef\.measureLayout === 'function'\) \{\n        sectionRef\.measureLayout\(\n          contentRef as unknown as number,\n          \(_x: number, y: number\) => \{\n            scrollRef\.current\?\.scrollTo\(\{\n              y: Math\.max\(0, y - 100\),\n              animated: true,\n            \}\);\n          \},\n          \(\) => \{\},\n        \);\n      \}\n    \}, 150\);\n    return \(\) => clearTimeout\(t\);\n  \}, \[categoryDropdownOpen, currentStep\]\);\n\n/, '');

// 5. Variables
content = content.replace(/  const filteredCategories = useMemo\(\(\) => \{\n    const queryText = normalizeTextLower\(categorySearch\);\n    if \(!queryText\) return businessCategories;\n    return businessCategories\.filter\(\(cat\) =>\n      normalizeTextLower\(cat\)\.includes\(queryText\),\n    \);\n  \}, \[businessCategories, categorySearch\]\);\n\n/, '');

content = content.replace(/  const normalizedCategorySearch = normalizeTextLower\(categorySearch\);\n  const canCreateCategory = !!normalizedCategorySearch\n    && !businessCategories\.some\(\(cat\) => normalizeTextLower\(cat\) === normalizeTextLower\(normalizedCategorySearch\)\);\n  const showCategoryDropdown = categoryDropdownOpen && !companyCategory && \(filteredCategories\.length > 0 \|\| canCreateCategory\);\n/, '');

// 6. Methods
content = content.replace(/  const handleSelectCategory = \([\s\S]*?clearError\('companyCategory'\);\n  };\n\n  const handleClearCategory = \(\) => \{\n    setCompanyCategory\(''\);\n    setCategorySearch\(''\);\n    setCategoryDropdownOpen\(false\);\n  };\n\n/, '');
content = content.replace(/  const handleRequestCategory = async \(\) => \{[\s\S]*?failed to send category request.*\}\n  \};\n/, '');

// 7. Validation
content = content.replace(/      if \(!companyCategory\.trim\(\)\) nextErrors\.companyCategory = t\('register\.companyCategoryRequired', 'Company category is required'\);\n/, '');

// 8. Create Account
content = content.replace(/    const pendingCategory = companyCategory\.trim\(\);\n\n    \/\/ Check if the company category has a pending request\n    if \(pendingCategory\) \{\n      const pendingRequest = await getPendingCategoryRequest\(pendingCategory\);\n      if \(pendingRequest\) \{\n        Alert\.alert\(\n          t\('common\.error', 'Error'\),\n          t\('register\.categoryPendingApproval', 'Please wait 24 hours until admin approves category'\)\n        \);\n        return;\n      \}\n    \}\n\n/, '');
content = content.replace(/businessCategory: companyCategory\.trim\(\)/, "businessCategory: ''");

// 9. JSX
content = content.replace(/          <Text style=\{styles\.inputLabel\}>\{t\('register\.companyCategory', 'Company Category'\)\}<\/Text>[\s\S]*?<\/View>\n\n/, '');

// 10. keyboardDismissMode
content = content.replace(/keyboardDismissMode=\{categoryDropdownOpen \? 'none' : 'on-drag'\}/, "keyboardDismissMode='on-drag'");

fs.writeFileSync('src/screens/auth/RegisterScreen.tsx', content);
