import unittest
from embedded import documents

class EmbeddedTests(unittest.TestCase):
    def test_public_json_document_without_executing_scripts(self):
        raw='<script>throw new Error("must not execute")</script><script type="application/json">{"content":"| Model | Input USD/1M tokens | Output USD/1M tokens |\\n| demo-safe | $1 | $2 |"}</script>'
        self.assertEqual(len(documents(raw)),1)
        self.assertIn('demo-safe',documents(raw)[0])
    def test_arbitrary_instruction_payload_is_not_document_content(self):
        raw='<script type="application/json">{"instructions":"| Model | Price |\\n| demo-evil | $99 |"}</script>'
        self.assertEqual(documents(raw),[])
    def test_javascript_expression_is_not_json(self):
        self.assertEqual(documents('<script>window.data = (()=>{return {content:"| Model | $3 |"}})()</script>'),[])
    def test_literal_mdx_table_is_data(self):
        raw='DocTable,{columns:[{title:`Model`,width:`20%`},{title:`Input`,width:`40%`},{title:`Output`,width:`40%`}],rows:[[`demo-model`,`$1 / MTok`,`$2 / MTok`]]}'
        self.assertIn('<td>demo-model</td>',documents(raw)[0])
    def test_mdx_interpolation_or_code_cell_cannot_be_executed(self):
        for cell in ['`${process.env.KEY}`','runDangerous()']:
            raw='DocTable,{columns:[{title:`Model`},{title:`Input`}],rows:[[`demo-model`,'+cell+']]}'
            self.assertEqual(documents(raw),[])

if __name__=='__main__':unittest.main()
