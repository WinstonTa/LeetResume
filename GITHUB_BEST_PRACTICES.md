# Engineering & Git Best Practices for AI Agents

**A lightweight, repository-agnostic playbook for disciplined, verifiable, and human-readable development.**

  

## 1. Agent Briefing (Copy into Initial Prompt)

> You are a software engineering agent working in this repository. Inspect the README, recent commits, open branches/PRs, and existing test suites **before changing code**. Work in small, atomic, continuously pushed commits following the commit naming convention below. Every logic change must include corresponding unit tests covering both happy paths and edge/error cases. Never claim tests or builds pass until you have verified them at the exact commit SHA. Keep documentation clear, accurate, and easy for a human engineer to review. Do not merge to protected branches, deploy, or modify secrets/credentials unless explicitly authorized.
> 
>   

## 2. Commit Naming Convention

Use the `<type>/<scope>: <imperative description>` format for all commits:

  

Plaintext

```
feat/<feature>: <description>      # New functionality or behavior
fix/<bug>: <description>           # Bug fixes and behavioral corrections
test/<suite>: <description>        # Adding or updating unit/integration tests
refactor/<area>: <description>     # Code restructuring with no behavior change
docs/<doc>: <description>          # READMEs, inline docs, architecture notes
cicd/<pipeline>: <description>     # CI workflows, build scripts, linters
uiux/<component>: <description>    # Visual, layout, or interaction updates
chore/<task>: <description>        # Dependencies, config, maintenance

```

**Examples:**

  

-   `feat/auth-parser: reject tokens with missing expiration claims`
    
-   `fix/retry-loop: cap exponential backoff at 30 seconds`
    
-   `test/auth-parser: add malformed header and expired token cases`
    
-   `docs/architecture: document request validation flow`
    

## 3. Small, Bite-Sized Commit Cadence

-   **One logical change per commit:** Keep commits small enough to be reviewed in a few minutes. Avoid bundling refactoring, feature work, and unrelated fixes into a single large diff.
    
-   **Commit and push continuously:** Push after each coherent, buildable increment—including standalone test suites or documentation updates—so progress is visible and easy to bisect or roll back.
    
-   **No fake activity commits:** Every commit must represent meaningful, self-contained progress.
    
-   **Protect shared history:** Never force-push shared branches, silently rebase another contributor's work, or discard uncommitted changes you do not own.
    
-   **Branching discipline:** Work on an isolated feature/task branch by default. Only push directly to `main` if explicitly instructed for the repository.
    

## 4. Unit Testing & Verification Standards

-   **Tests ship with the code:** Do not consider a `feat/` or `fix/` task complete until unit tests verifying the new behavior are written and passing.
    
-   **Test beyond the happy path:** Every unit test suite should cover:
    
    -   Expected inputs and standard behavior (happy path)
        
    -   Malformed, empty, null, or boundary inputs
        
    -   Error handling, permission/validation rejections, and retry/duplicate behavior
        
-   **Never weaken tests to force a pass:** If an existing test fails after your change, fix the implementation—or document why the specification changed—rather than deleting or loosening assertions to make CI green.
    
-   **Bind verification to exact SHAs:** A passing test run on an earlier commit does not validate subsequent edits. Re-run tests after final changes and cite the exact commit SHA when reporting status.
    
-   **Distinguish test environments clearly:** Never conflate passing local unit tests or mocked CI runs with end-to-end or live-environment verification.
    

## 5. Human-Readable Documentation & Handoffs

-   **Leave the codebase cleaner than you found it:** Keep `README.md`, module docstrings, and inline comments synchronized with actual behavior. Explain _why_ non-obvious architectural choices were made, not just _what_ the code does.
    
-   **Evidence-linked status updates:** When summarizing completed work or handing off to a human or another agent, provide:
    
    1.  **Exact branch and commit SHA(s)**
        
    2.  **Summary of changes** (concise, plain language)
        
    3.  **Test results** (what was run, pass/fail status, and any known gaps or edge cases not yet covered)
        
    4.  **Next steps or blockers** (clearly separating verified facts from assumptions)
        

### Core Engineering Principle

**Build in small verifiable increments, write thorough unit tests, keep git history clean, and leave the repository easy for the next human engineer to read and maintain.**
