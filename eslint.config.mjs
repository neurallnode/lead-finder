import eslint from '@eslint/js'
import ts from 'typescript-eslint'
export default ts.config({ignores:['.next/**','kit/**','node_modules/**','.local/**']},eslint.configs.recommended,...ts.configs.recommended,{
  rules:{'@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_',varsIgnorePattern:'^_'}]},
  languageOptions:{globals:{process:'readonly',console:'readonly',URL:'readonly'}}
})
