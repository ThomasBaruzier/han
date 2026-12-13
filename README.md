# Han

Han is a browser app for studying Korean lessons 1-7. You can practice
vocabulary and grammar, review mistakes, and take mock exams. No account
is required.

## Study

In Practice, choose the lessons you want to review. For the final, select
**Final + vocabulary** to cover lessons 4-7 and vocabulary from lessons 1-3.
See the [final study guide](docs/final.md) for topics and examples.

Choose an answer or select **I don't know** to see the correct answer.
For a mock exam, open **Exam**. You get up to 30 questions and see your
results at the end.

## Save your progress

Han saves progress in your browser. Use the same browser and web address
when you return. Before clearing browser data or switching devices, export
a backup from **Settings**. Import it there to restore your progress.

## Run locally

Install Node.js 22.12.0 or later, npm, and Python 3. From the project
folder, run:

```sh
npm ci
npm run build
python3 -m http.server 8080 --directory dist
```

Open http://localhost:8080. After editing the source, run `npm run build`
again and refresh the page.
