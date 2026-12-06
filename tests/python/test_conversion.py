import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PYTHON_DIR = ROOT / "python"
FIXTURE = ROOT / "tests" / "fixtures" / "input-forms.xml"

sys.path.insert(0, str(PYTHON_DIR))

from forms_converter import InputFormsToSubmissionFormsConverter  # noqa: E402


def run_cli(*args):
    # Mesmo ambiente que o engine Node usa: saída em UTF-8, independente da codificação do Windows
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [sys.executable, str(PYTHON_DIR / "run_conversion.py"), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )


class RunConversionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.output = Path(self.tmp.name) / "output"

    def tearDown(self):
        self.tmp.cleanup()

    def convert_fixture(self):
        result = run_cli(str(FIXTURE), str(self.output))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return (
            ET.parse(self.output / "submission-forms.xml").getroot(),
            ET.parse(self.output / "item-submission.xml").getroot(),
        )

    def test_gera_os_dois_arquivos_de_saida(self):
        submission, item = self.convert_fixture()

        self.assertEqual(submission.tag, "input-forms")
        self.assertEqual(item.tag, "item-submission")

    def test_formularios_viram_nomes_em_minusculas(self):
        submission, _ = self.convert_fixture()

        names = [form.get("name") for form in submission.find("form-definitions").findall("form")]
        self.assertEqual(names, ["thesis", "td"])

    def test_form_map_gera_submission_map_e_ignora_formulario_inexistente(self):
        _, item = self.convert_fixture()

        mapped = {m.get("collection-handle"): m.get("submission-name") for m in item.find("submission-map").findall("name-map")}
        self.assertEqual(mapped, {"default": "td", "123456789/1": "thesis"})

    def test_processo_criado_para_cada_formulario(self):
        _, item = self.convert_fixture()

        processes = {p.get("name") for p in item.find("submission-processes").findall("submission-process")}
        self.assertEqual(processes, {"thesis", "td"})

    def test_tipos_descontinuados_nao_aparecem_na_saida(self):
        submission, _ = self.convert_fixture()

        types = {node.text for node in submission.iter("input-type")}
        self.assertTrue(types.isdisjoint({"twobox", "checkbox", "series", "qualdrop_value"}), types)
        self.assertIn("name", types)

    def test_entrada_inexistente_termina_com_codigo_1(self):
        result = run_cli(str(self.output / "nao-existe.xml"), str(self.output))

        self.assertEqual(result.returncode, 1)


class FormsConverterTest(unittest.TestCase):
    def test_input_type_duplicado_e_removido_e_o_log_mostra_o_campo(self):
        field = ET.Element("field")
        ET.SubElement(field, "dc-element").text = "subject"
        ET.SubElement(field, "input-type").text = "onebox"
        ET.SubElement(field, "input-type").text = "twobox"
        converter = InputFormsToSubmissionFormsConverter(verbose=True)

        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            converter.normalize_field(field)

        self.assertEqual(len(field.findall("input-type")), 1)
        self.assertIn("subject", output.getvalue())

    def test_twobox_vira_name_com_visibility_submit(self):
        field = ET.Element("field")
        ET.SubElement(field, "input-type").text = "twobox"

        InputFormsToSubmissionFormsConverter().convert_input_type(field)

        self.assertEqual(field.find("input-type").text, "name")
        self.assertEqual(field.find("visibility").text, "submit")

    def test_checkbox_vira_dropdown_com_aviso_na_hint(self):
        field = ET.Element("field")
        ET.SubElement(field, "input-type").text = "checkbox"
        ET.SubElement(field, "hint").text = "Area"

        InputFormsToSubmissionFormsConverter().convert_input_type(field)

        self.assertEqual(field.find("input-type").text, "dropdown")
        self.assertIn("[CONVERTIDO DE CHECKBOX]", field.find("hint").text)

    def test_comentarios_de_campos_e_value_pairs_sao_preservados(self):
        source_xml = """<?xml version="1.0"?>
<input-forms>
  <form-definitions>
    <form name="Teste">
      <page number="1">
        <field>
          <dc-element>title</dc-element>
          <input-type>onebox</input-type>
        </field>
        <!-- <field><dc-element>publisher</dc-element></field> -->
      </page>
    </form>
  </form-definitions>
  <form-value-pairs>
    <!-- <value-pairs value-pairs-name="common_ies" dc-term="publisher"/> -->
    <value-pairs value-pairs-name="ativo" dc-term="type"/>
  </form-value-pairs>
</input-forms>
"""
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "input-forms.xml"
            destination = Path(tmp) / "submission-forms.xml"
            source.write_text(source_xml, encoding="utf-8")
            InputFormsToSubmissionFormsConverter().convert(source, destination)
            output = destination.read_text(encoding="utf-8")

        self.assertIn("<!-- <field><dc-element>publisher</dc-element></field> -->", output)
        self.assertIn('<!-- <value-pairs value-pairs-name="common_ies" dc-term="publisher"/> -->', output)
        self.assertEqual(ET.fromstring(output).find(".//row/field/dc-element").text, "title")


if __name__ == "__main__":
    unittest.main()
